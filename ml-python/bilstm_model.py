"""
PyTorch Bi-LSTM Legal Risk Classifier & Training Utility (matching Fig. 3.2 & Section 1.5.7):
  Input (batch, seq_len, 384) Sentence-BERT token/chunk embeddings
    -> nn.LSTM(384, 128, bidirectional=True, batch_first=True)
    -> Temporal Max Pooling -> (batch, 256)
    -> Linear(256, 128) -> ReLU -> Dropout(0.5) -> Linear(128, 3) -> Softmax
"""

from __future__ import annotations

import os
from pathlib import Path
from typing import Dict, List, Optional, Tuple

try:
    import torch
    import torch.nn as nn
    import torch.nn.functional as F
    TORCH_AVAILABLE = True
except ImportError:
    TORCH_AVAILABLE = False
    torch = None  # type: ignore
    nn = None  # type: ignore
    F = None  # type: ignore

RISK_LABELS = ("LOW", "MEDIUM", "HIGH")
DEFAULT_WEIGHTS_PATH = Path(__file__).resolve().parent / "bilstm_risk_weights.pt"

if TORCH_AVAILABLE:

    class BiLSTMRiskNet(nn.Module):
        def __init__(
            self,
            input_dim: int = 384,
            hidden_dim: int = 128,
            num_classes: int = 3,
            dropout_rate: float = 0.5,
        ) -> None:
            super().__init__()
            self.lstm = nn.LSTM(
                input_size=input_dim,
                hidden_size=hidden_dim,
                num_layers=1,
                batch_first=True,
                bidirectional=True,
            )
            self.fc1 = nn.Linear(hidden_dim * 2, hidden_dim)
            self.relu = nn.ReLU()
            self.dropout = nn.Dropout(p=dropout_rate)
            self.fc2 = nn.Linear(hidden_dim, num_classes)

        def forward(self, x: "torch.Tensor") -> "torch.Tensor":
            # x: (batch, seq_len, 384)
            lstm_out, _ = self.lstm(x)  # (batch, seq_len, 256)
            pooled, _ = torch.max(lstm_out, dim=1)  # temporal max-pooling -> (batch, 256)
            h = self.dropout(self.relu(self.fc1(pooled)))
            return self.fc2(h)

        def predict_probs(self, x: "torch.Tensor") -> List[float]:
            self.eval()
            with torch.no_grad():
                logits = self.forward(x)
                probs = F.softmax(logits, dim=-1)[0].cpu().tolist()
            return [float(p) for p in probs]


# Curated CUAD-aligned seed training pairs for calibrating/training the Bi-LSTM weights
CUAD_TRAINING_SAMPLES: List[Tuple[str, int]] = [
    # LOW (0)
    ("This Agreement is entered into as of March 21, 2019 by and between Supplier and Distributor.", 0),
    ("All notices, requests, and demands hereunder shall be in writing and delivered to the notice address.", 0),
    ("Neither party shall issue a press release or public announcement without prior written approval.", 0),
    ("This Agreement may be executed in one or more counterparts, each deemed an original.", 0),
    ("The headings in this Agreement are for reference only and shall not affect interpretation.", 0),
    ("Effective Date means the date on which both parties execute this Master Services Agreement.", 0),
    ("Licensee grants Licensor a covenant not to sue with respect to authorized integration testing.", 0),
    ("Affiliates of Licensee may exercise usage rights under the enterprise subscription scope.", 0),
    # MEDIUM (1)
    ("Supplier shall have audit rights to inspect the books and records of Distributor upon 15 days notice.", 1),
    ("This Agreement shall be governed by and construed in accordance with the laws of the State of Delaware.", 1),
    ("Either party may terminate this Agreement for convenience without cause upon 60-day written notice.", 1),
    ("Distributor shall maintain commercial general liability insurance coverage of at least $2,000,000 USD.", 1),
    ("Manufacturer warrants that products are free from defects for a warranty period of 24 months.", 1),
    ("This Agreement shall automatically renew for successive 1 year renewal periods unless 90 days notice is given.", 1),
    ("Licensor grants Licensee a non-transferable, non-sublicensable license to distribute the Software.", 1),
    ("Maximum volume restriction shall not exceed 5,000 units per quarter without written approval.", 1),
    # HIGH (2)
    ("Distributor shall indemnify Supplier for all losses, damages, claims, and expenses without limitation under uncapped liability.", 2),
    ("Seller aggregate liability for indemnification claims shall not exceed $5,000,000 USD except for fraud.", 2),
    ("For a period of 2 years after termination, Distributor shall not engage in any competing business or non-compete violation.", 2),
    ("Supplier grants Distributor an exclusive right and sole appointment within the designated Territory.", 2),
    ("Neither this Agreement nor any rights hereunder may be assigned or delegated without prior written consent.", 2),
    ("Any Change of Control involving acquisition of more than 50% of voting equity requires Supplier consent.", 2),
    ("Licensee hereby assigns all right, title, and interest in derivative IP as work made for hire.", 2),
    ("If Franchisee terminates early without cause, Franchisee shall pay liquidated damages equal to 6 months fees.", 2),
    ("Distributor commits to a minimum annual purchase requirement of $1,250,000 USD per contract year.", 2),
    ("Manufacturer grants Distributor a 30-day right of first refusal (ROFR) before appointing another distributor.", 2),
    ("Licensee shall pay Licensor revenue sharing royalties of 35% of Net Collected Revenue monthly.", 2),
    ("Upon termination, Distributor shall cease Trade Mark use and provide post-termination transition services.", 2),
]


def split_clause_sequence(text: str, window_words: int = 8, stride: int = 4) -> List[str]:
    words = text.strip().split()
    if not words:
        return [""]
    if len(words) <= window_words:
        return [" ".join(words)]
    chunks: List[str] = []
    for i in range(0, len(words), stride):
        chunk = " ".join(words[i : i + window_words])
        chunks.append(chunk)
        if i + window_words >= len(words):
            break
    return chunks


def train_and_save_bilstm(embed_fn, weights_path: Optional[Path] = None, epochs: int = 45) -> Dict[str, float]:
    if not TORCH_AVAILABLE:
        raise RuntimeError("PyTorch is required to train the Bi-LSTM risk classifier.")

    target = weights_path or DEFAULT_WEIGHTS_PATH
    torch.manual_seed(42)
    model = BiLSTMRiskNet(input_dim=384, hidden_dim=128, num_classes=3, dropout_rate=0.5)
    optimizer = torch.optim.AdamW(model.parameters(), lr=2.5e-3, weight_decay=1e-4)
    criterion = nn.CrossEntropyLoss()

    encoded_samples = []
    for text, label in CUAD_TRAINING_SAMPLES:
        seq_texts = split_clause_sequence(text)
        seq_vecs = [embed_fn(chunk) for chunk in seq_texts]
        x_tensor = torch.tensor([seq_vecs], dtype=torch.float32)  # (1, seq_len, 384)
        y_tensor = torch.tensor([label], dtype=torch.long)
        encoded_samples.append((x_tensor, y_tensor))

    model.train()
    final_loss = 0.0
    for _ in range(epochs):
        total_loss = 0.0
        for x_t, y_t in encoded_samples:
            optimizer.zero_grad()
            logits = model(x_t)
            loss = criterion(logits, y_t)
            loss.backward()
            optimizer.step()
            total_loss += float(loss.item())
        final_loss = total_loss / max(len(encoded_samples), 1)

    model.eval()
    correct = 0
    with torch.no_grad():
        for x_t, y_t in encoded_samples:
            pred = int(torch.argmax(model(x_t), dim=-1).item())
            if pred == int(y_t.item()):
                correct += 1
    acc = correct / max(len(encoded_samples), 1)

    torch.save(
        {
            "state_dict": model.state_dict(),
            "input_dim": 384,
            "hidden_dim": 128,
            "train_accuracy": acc,
            "final_loss": final_loss,
        },
        str(target),
    )
    return {"train_accuracy": round(acc, 4), "final_loss": round(final_loss, 4)}
