"""
CLI helper to train & checkpoint the PyTorch Bi-LSTM risk classifier on CUAD samples.
Run during Docker build or offline model preparation:
  python3 train_bilstm.py
"""

from ml_engine import generate_384_embedding
from bilstm_model import DEFAULT_WEIGHTS_PATH, TORCH_AVAILABLE, train_and_save_bilstm


if __name__ == "__main__":
    if not TORCH_AVAILABLE:
        print("PyTorch is not installed; skipping Bi-LSTM checkpoint pre-training.")
    else:
        metrics = train_and_save_bilstm(generate_384_embedding, DEFAULT_WEIGHTS_PATH, epochs=45)
        print(f"Saved PyTorch Bi-LSTM weights to {DEFAULT_WEIGHTS_PATH}: {metrics}")
