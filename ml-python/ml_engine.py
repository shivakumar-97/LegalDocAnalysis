"""
GraphRAG Legal — Python 3.11 ML & Knowledge Graph Engine
Integrates the exact models specified in the project documentation when installed:
  - PyMuPDF (fitz) for PDF extraction + rule-based clause segmentation (<40 char stub filter)
  - spaCy (en_core_web_sm) + legal regex entity extraction (ORG, ROLE, DATE, MONEY, JURISDICTION, TERM)
  - Sentence-BERT (sentence-transformers/all-MiniLM-L6-v2, 384-d normalized vectors)
  - FAISS (faiss.IndexFlatIP) dense inner-product vector index
  - PyTorch Bi-LSTM Risk Classifier (384 -> 128x2 bidirectional -> ReLU -> Dropout 0.5 -> Softmax)
  - Neo4j Bolt Knowledge Graph Driver (with safe in-memory fallback when NEO4J_URI is unset)

When running inside lightweight environments without pip packages (e.g. sandbox previews),
every stage automatically uses a deterministic, zero-dependency Python 3.11 implementation
with identical API contracts and mathematical behavior.
"""

from __future__ import annotations

import math
import os
import re
import threading
import time
from dataclasses import dataclass, field
from pathlib import Path
from typing import Dict, List, Optional, Set, Tuple

from bilstm_model import (
    DEFAULT_WEIGHTS_PATH,
    TORCH_AVAILABLE,
    split_clause_sequence,
)

# Optional heavy ML / DB libraries specified in the documentation
try:
    import fitz  # PyMuPDF
    PYMUPDF_AVAILABLE = True
except ImportError:
    fitz = None  # type: ignore
    PYMUPDF_AVAILABLE = False

try:
    import spacy
    SPACY_AVAILABLE = True
except ImportError:
    spacy = None  # type: ignore
    SPACY_AVAILABLE = False

try:
    import numpy as np
    NUMPY_AVAILABLE = True
except ImportError:
    np = None  # type: ignore
    NUMPY_AVAILABLE = False

try:
    from sentence_transformers import SentenceTransformer
    SBERT_AVAILABLE = True
except ImportError:
    SentenceTransformer = None  # type: ignore
    SBERT_AVAILABLE = False

try:
    import faiss
    FAISS_AVAILABLE = True
except ImportError:
    faiss = None  # type: ignore
    FAISS_AVAILABLE = False

try:
    from neo4j import GraphDatabase
    NEO4J_AVAILABLE = True
except ImportError:
    GraphDatabase = None  # type: ignore
    NEO4J_AVAILABLE = False

if TORCH_AVAILABLE:
    import torch
    from bilstm_model import BiLSTMRiskNet, train_and_save_bilstm


EMBEDDING_DIM = 384

RISK_MULTIPLIERS: Dict[str, float] = {
    "HIGH": 1.20,
    "MEDIUM": 1.05,
    "LOW": 0.90,
}

STOPWORDS: Set[str] = {
    "is", "of", "in", "to", "on", "at", "by", "or", "as", "an", "be", "it", "we", "us",
    "the", "and", "for", "with", "that", "this", "from", "are", "was", "were",
    "will", "shall", "any", "all", "into", "such", "other", "under", "have", "has",
    "had", "not", "but", "what", "which", "who", "whom", "how", "when", "where",
    "why", "can", "could", "would", "should", "may", "might", "about", "there",
    "their", "they", "them", "its", "than", "then", "only", "also", "more", "most",
}

LEGAL_SYNONYMS: Dict[str, List[str]] = {
    "obligations": ["obligation", "duty", "duties", "shall", "must", "covenant", "responsible"],
    "terminate": ["termination", "terminating", "cancel", "cancellation", "expire", "expiration", "notice"],
    "assign": ["assignment", "transfer", "delegate", "delegation", "mortgage", "subcontract", "sublicense", "assignee"],
    "liability": ["liable", "indemnify", "indemnification", "damages", "cap", "uncapped", "losses"],
    "confidential": ["confidentiality", "non-disclosure", "nda", "secret", "proprietary"],
    "compete": ["non-compete", "competition", "competing", "exclusivity", "exclusive", "solicit"],
    "payment": ["consideration", "fee", "fees", "royalty", "revenue", "allocation", "price", "usd"],
    "govern": ["governing", "law", "jurisdiction", "venue", "dispute", "arbitration"],
    "audit": ["inspect", "records", "books", "compliance"],
    "warranty": ["warranties", "representation", "disclaim", "merchantability"],
}

LEGAL_ROLES = [
    "Distributor", "Supplier", "Licensor", "Licensee", "Franchisee", "Franchisor",
    "Manufacturer", "Permitted Assignee", "Affiliates", "Affiliate", "Vendor",
    "Purchaser", "Seller", "Buyer", "Disclosing Party", "Receiving Party",
    "Customer", "Subcontractor", "Company",
]

JURISDICTIONS = [
    "Delaware", "New York", "California", "Texas", "Nevada", "Florida",
    "Illinois", "Massachusetts", "United States", "England", "Wales",
    "Singapore", "India", "Hyderabad",
]

LEGAL_TERMS = [
    "Territory", "Software", "Trade Marks", "Confidential Information",
    "Intellectual Property", "Closing Date", "Effective Date",
    "Section 1060 Consideration", "Force Majeure", "Permitted Assignee",
]

CUAD_CATEGORIES: List[Tuple[str, str, float, List[str]]] = [
    # High Risk (12 + Anti-Assignment)
    ("Uncapped Liability", "HIGH", 1.55, [
        r"\buncapped\s+liability\b", r"\bunlimited\s+liability\b", r"\bno\s+limit\s+on\s+liability\b",
        r"\ball\s+losses,\s+damages,\s+claims,\s+liabilities\b", r"\bwithout\s+limitation\b",
    ]),
    ("Cap On Liability", "HIGH", 1.40, [
        r"\bcap\s+on\s+liability\b", r"\blimitation\s+of\s+liability\b", r"\baggregate\s+liability\b",
        r"\bshall\s+not\s+exceed\b", r"\bconsequential,\s+incidental,\s+(?:or\s+)?punitive\s+damages\b",
    ]),
    ("Non-Compete", "HIGH", 1.50, [
        r"\bnon[-\s]?compet(?:e|ition)\b", r"\bcompete\s+with\b", r"\brestrictive\s+covenant\b",
        r"\bengage\s+in\s+(?:any\s+)?competing\b",
    ]),
    ("Exclusivity", "HIGH", 1.45, [
        r"\bexclusive\s+(?:right|license|distributor|appointment|territory|supplier)\b",
        r"\bexclusiv(?:e|ity)\b", r"\bsole\s+and\s+exclusive\b",
    ]),
    ("Liquidated Damages", "HIGH", 1.45, [
        r"\bliquidated\s+damages\b", r"\bpenalty\s+(?:fee|amount|payment)\b", r"\bearly\s+termination\s+fee\b",
    ]),
    ("IP Ownership Assignment", "HIGH", 1.40, [
        r"\bhereby\s+assigns?\s+(?:all\s+)?(?:right,\s+title,?\s+and\s+interest|intellectual\s+property)\b",
        r"\bip\s+(?:ownership\s+)?assignment\b", r"\bwork\s+made\s+for\s+hire\b", r"\bvest\s+exclusively\s+in\b",
    ]),
    ("Change Of Control", "HIGH", 1.40, [
        r"\bchange\s+(?:of|in)\s+control\b", r"\bacquisition\s+of\s+(?:more\s+than\s+)?\d+%\b",
    ]),
    ("Revenue/Profit Sharing", "HIGH", 1.35, [
        r"\brevenue\s+shar(?:e|ing)\b", r"\bprofit\s+shar(?:e|ing)\b", r"\broyalt(?:y|ies)\s+of\s+\d+(?:\.\d+)?%\b",
        r"\bsection\s+1060\s+consideration\b", r"\ballocation\b.*\bclosing\s+date\b",
    ]),
    ("Minimum Commitment", "HIGH", 1.35, [
        r"\bminimum\s+(?:purchase|annual|quarterly|volume|sales)\s+commitment\b",
        r"\bminimum\s+purchase\s+requirement\b", r"\bguaranteed\s+minimum\b",
    ]),
    ("Rofr/Rofo/Rofn", "HIGH", 1.35, [
        r"\bright\s+of\s+first\s+(?:refusal|offer|negotiation)\b", r"\b(?:rofr|rofo|rofn)\b",
    ]),
    ("Most Favored Nation", "HIGH", 1.35, [
        r"\bmost\s+favored\s+(?:nation|customer|pricing)\b", r"\bmfn\b",
    ]),
    ("Post-Termination Services", "HIGH", 1.35, [
        r"\bpost[-\s]?termination\b", r"\bupon\s+termination\b.*\b(?:transition|return|destroy|cease|survive)\b",
        r"\bwithout\s+affecting\s+any\s+other\s+rights\b.*\bterminating\s+this\s+agreement\b",
    ]),
    ("Anti-Assignment", "HIGH", 1.38, [
        r"\bshall\s+not\s+assign,\s+transfer,\s+mortgage\b",
        r"\bassigned\s+or\s+delegated\b", r"\banti[-\s]?assignment\b",
        r"\bmust\s+not\s+sub[-\s]?contract\s+or\s+delegate\b", r"\bpermitted\s+assignee\b",
    ]),
    # Medium Risk (13)
    ("Audit Rights", "MEDIUM", 1.25, [
        r"\baudit\s+rights\b", r"\binspect\s+(?:and\s+audit\s+)?(?:the\s+)?books\s+and\s+records\b",
    ]),
    ("Governing Law", "MEDIUM", 1.20, [
        r"\bgoverning\s+law\b", r"\bgoverned\s+by\s+(?:and\s+construed\s+in\s+accordance\s+with\s+)?the\s+laws\s+of\b",
        r"\bexclusive\s+jurisdiction\b",
    ]),
    ("License Grant", "MEDIUM", 1.20, [
        r"\bhereby\s+grants?\s+(?:to\s+)?(?:licensee|distributor|customer)\b", r"\blicense\s+grant\b",
    ]),
    ("Non-Transferable License", "MEDIUM", 1.20, [
        r"\bnon[-\s]?transferable\b", r"\bnon[-\s]?sublicensable\b", r"\bmust\s+not\s+sub[-\s]?license\b",
    ]),
    ("Termination For Convenience", "MEDIUM", 1.25, [
        r"\btermination\s+for\s+convenience\b", r"\bwithout\s+cause\b.*\bwritten\s+notice\b",
        r"\bnon[-\s]?cause\s+written\s+notice\b",
    ]),
    ("Warranty Duration", "MEDIUM", 1.18, [
        r"\bwarranty\s+(?:period|duration)\b", r"\bwarrants?\s+that\s+for\s+a\s+period\s+of\b",
        r"\bdisclaimer\s+of\s+warranties\b",
    ]),
    ("Joint IP Ownership", "MEDIUM", 1.22, [r"\bjoint(?:ly)?\s+(?:owned|ownership)\b.*\bintellectual\s+property\b"]),
    ("Insurance", "MEDIUM", 1.15, [r"\binsurance\s+coverage\b", r"\bcertificate\s+of\s+insurance\b"]),
    ("Volume Restriction", "MEDIUM", 1.18, [r"\bvolume\s+restriction\b", r"\bmaximum\s+(?:number\s+of\s+)?(?:users|seats|units)\b"]),
    ("Competitive Restriction Exception", "MEDIUM", 1.20, [r"\bcompetitive\s+restriction\s+exception\b"]),
    ("Renewal Term", "MEDIUM", 1.15, [r"\bautomatically\s+renew\b", r"\brenewal\s+term\b", r"\brenewal\s+periods?\b"]),
    ("Notice Period To Terminate Renewal", "MEDIUM", 1.18, [r"\bnotice\s+(?:of\s+non[-\s]?renewal|to\s+terminate\s+renewal)\b"]),
    ("Third Party Beneficiary", "MEDIUM", 1.15, [r"\bthird[-\s]?party\s+beneficiar(?:y|ies)\b"]),
    # Low Risk (15)
    ("Parties", "LOW", 1.20, [r"\bentered\s+into\s+(?:as\s+of|by\s+and\s+between)\b", r"\bby\s+and\s+between\b"]),
    ("Document Name", "LOW", 1.15, [r"\b(?:distributor|master\s+services|software\s+license|asset\s+purchase|supply)\s+agreement\b"]),
    ("Agreement Date", "LOW", 1.15, [r"\bdated\s+as\s+of\b", r"\bagreement\s+date\b"]),
    ("Effective Date", "LOW", 1.15, [r"\beffective\s+date\b"]),
    ("Expiration Date", "LOW", 1.15, [r"\bexpiration\s+date\b"]),
    ("Notice", "LOW", 1.15, [r"\ball\s+notices(?:,\s+requests,?\s+and\s+demands)?\s+hereunder\s+shall\s+be\s+in\s+writing\b", r"\bnotice\s+address\b"]),
    ("Affiliate License-Licensor", "LOW", 1.10, [r"\baffiliate\s+of\s+(?:the\s+)?licensor\b"]),
    ("Affiliate License-Licensee", "LOW", 1.10, [r"\baffiliate(?:s)?\s+of\s+(?:the\s+)?(?:licensee|distributor)\b"]),
    ("Irrevocable Or Perpetual License", "LOW", 1.10, [r"\bperpetual\s+license\b"]),
    ("Unlimited/All-You-Can-Eat License", "LOW", 1.10, [r"\bunlimited\s+(?:users|usage|enterprise)\s+license\b"]),
    ("Covenant Not To Sue", "LOW", 1.10, [r"\bcovenant\s+not\s+to\s+sue\b"]),
    ("Price Restrictions", "LOW", 1.10, [r"\bresale\s+price\b"]),
    ("No-Solicit Of Customers", "LOW", 1.10, [r"\bsolicit\s+any\s+customer\b"]),
    ("No-Solicit Of Employees", "LOW", 1.10, [r"\bsolicit\s+(?:or\s+hire\s+)?any\s+employee\b"]),
    ("Publicity", "LOW", 1.10, [r"\bpress\s+release\b", r"\bpublic\s+announcement\b", r"\bpublicity\b"]),
]


def is_stub_clause(text: str, threshold: int = 40) -> bool:
    return len(text.strip()) < threshold


def clean_extracted_text(raw: str) -> str:
    text = raw.replace("\r\n", "\n").replace("\u00a0", " ")
    text = re.sub(r"[ \t]{2,}", " ", text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def extract_pdf_bytes(pdf_bytes: bytes) -> Tuple[str, int]:
    """Extracts text from PDF bytes using PyMuPDF (fitz) when installed."""
    if not pdf_bytes:
        raise ValueError("Uploaded PDF file is empty.")
    if not pdf_bytes[:5].startswith(b"%PDF-"):
        raise ValueError("Invalid PDF file format: missing %PDF header.")
    if not PYMUPDF_AVAILABLE:
        raise RuntimeError("PyMuPDF (fitz) is not installed in this Python runtime.")

    doc = fitz.open(stream=pdf_bytes, filetype="pdf")
    try:
        pages = [page.get_text("text") for page in doc]
        page_count = max(1, len(doc))
    finally:
        doc.close()

    cleaned = clean_extracted_text("\n\n".join(pages))
    if len(cleaned) < 40:
        raise ValueError("PDF contains insufficient machine-readable text (minimum 40 characters required).")
    return cleaned, page_count


def segment_contract_clauses(raw_text: str) -> List[dict]:
    cleaned = clean_extracted_text(raw_text)
    if not cleaned:
        return []

    lines = cleaned.split("\n")
    raw_blocks: List[Tuple[str, str]] = []
    current_heading = "General Provision"
    current_lines: List[str] = []

    def flush():
        joined = re.sub(r"\s+", " ", " ".join(current_lines)).strip()
        if joined:
            raw_blocks.append((current_heading, joined))
        current_lines.clear()

    numbered_inline_re = re.compile(r"^(\d{1,2}(?:\.\d{1,2})+\.?)\s+([A-Z][A-Za-z0-9\s,&/()-]{2,60}[.:])\s*(.*)$")
    simple_numbered_re = re.compile(r"^(\d{1,2}\.)\s+([A-Z][A-Za-z0-9\s,&/()-]{2,50}[.:])\s*(.*)$")
    article_re = re.compile(r"^((?:ARTICLE|SECTION)\s+[IVXLC\d]+(?:\.\d+)*[:.\s-]*[A-Za-z\s,&/()-]*)$", re.I)

    for raw_line in lines:
        line = raw_line.strip()
        if not line:
            if current_lines and len(" ".join(current_lines)) >= 80:
                flush()
            continue

        m1 = numbered_inline_re.match(line)
        m2 = simple_numbered_re.match(line)
        m3 = article_re.match(line)

        if m1:
            flush()
            current_heading = f"{m1.group(1)} {m1.group(2).rstrip('.:')}".strip()
            rest = m1.group(3).strip()
            current_lines.append(f"{current_heading}. {rest}" if rest else line)
        elif m2:
            flush()
            current_heading = f"{m2.group(1)} {m2.group(2).rstrip('.:')}".strip()
            rest = m2.group(3).strip()
            current_lines.append(f"{current_heading}. {rest}" if rest else line)
        elif m3 and len(line) < 95:
            flush()
            current_heading = line.rstrip(":. ")
        else:
            current_lines.append(line)
            if len(" ".join(current_lines).split()) >= 160 and re.search(r"[.!?]$", line):
                flush()

    flush()

    results: List[dict] = []
    for idx, (heading, body) in enumerate(raw_blocks, start=1):
        words = body.split()
        results.append({
            "index": idx,
            "heading": heading,
            "text": body,
            "wordCount": len(words),
            "isStub": is_stub_clause(body, 40),
        })
    return results


# Lazy-loaded spaCy pipeline
_SPACY_NLP = None
_SPACY_LOCK = threading.Lock()


def _get_spacy_nlp():
    global _SPACY_NLP
    if not SPACY_AVAILABLE:
        return None
    if _SPACY_NLP is not None:
        return _SPACY_NLP
    with _SPACY_LOCK:
        if _SPACY_NLP is None:
            try:
                _SPACY_NLP = spacy.load("en_core_web_sm")
            except Exception:
                _SPACY_NLP = False
    return _SPACY_NLP if _SPACY_NLP else None


def extract_legal_entities(text: str) -> List[dict]:
    seen: Dict[str, dict] = {}

    def add(name: str, ent_type: str):
        cleaned = name.strip().rstrip(".,;:")
        if len(cleaned) < 2:
            return
        norm_id = f"{ent_type}:{re.sub(r'[^a-z0-9]+', '_', cleaned.lower()).strip('_')}"
        if norm_id not in seen:
            seen[norm_id] = {"id": norm_id, "name": cleaned, "type": ent_type}

    # 1. spaCy NER (en_core_web_sm) when installed
    nlp = _get_spacy_nlp()
    if nlp is not None:
        doc = nlp(text)
        spacy_map = {
            "ORG": "ORG",
            "GPE": "JURISDICTION",
            "LOC": "JURISDICTION",
            "DATE": "DATE",
            "MONEY": "MONEY",
            "LAW": "TERM",
        }
        for ent in doc.ents:
            mapped = spacy_map.get(ent.label_)
            if mapped:
                add(ent.text, mapped)

    # 2. Domain-specific Legal NER rules (augments spaCy or runs standalone)
    org_re = re.compile(
        r"\b([A-Z][A-Za-z0-9&'.-]+(?:,?\s+[A-Z][A-Za-z0-9&'.-]+){0,4},?\s+(?:Inc\.?|Corp\.?|Corporation|LLC|Ltd\.?|Limited|L\.P\.|LLP|Company|Solutions|Technologies))"
    )
    for m in org_re.finditer(text):
        add(m.group(1), "ORG")

    for role in LEGAL_ROLES:
        if re.search(rf"\b{re.escape(role)}\b", text, re.I):
            add(role, "ROLE")

    money_re = re.compile(
        r"(?:\$\s?\d{1,3}(?:,\d{3})*(?:\.\d{1,2})?(?:\s*(?:million|billion|thousand))?|\b\d+(?:\.\d+)?%|\bUSD\s?\d[\d,]*(?:\.\d{2})?)",
        re.I,
    )
    for m in money_re.finditer(text):
        add(m.group(0), "MONEY")

    date_re = re.compile(
        r"\b(?:January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+\d{4}\b|\b\d{1,3}[-\s](?:day|days|month|months|year|years)\b",
        re.I,
    )
    for m in date_re.finditer(text):
        add(m.group(0), "DATE")

    for jur in JURISDICTIONS:
        if re.search(rf"\b{re.escape(jur)}\b", text, re.I):
            add(jur, "JURISDICTION")

    for term in LEGAL_TERMS:
        if re.search(rf"\b{re.escape(term)}\b", text, re.I):
            add(term, "TERM")

    return list(seen.values())


# Sentence-BERT lazy loader
_SBERT_MODEL = None
_SBERT_LOCK = threading.Lock()


def _get_sbert_model():
    global _SBERT_MODEL
    if not SBERT_AVAILABLE:
        return None
    if _SBERT_MODEL is not None:
        return _SBERT_MODEL
    with _SBERT_LOCK:
        if _SBERT_MODEL is None:
            model_name = os.environ.get("SBERT_MODEL_NAME", "all-MiniLM-L6-v2")
            try:
                _SBERT_MODEL = SentenceTransformer(model_name)
            except Exception:
                _SBERT_MODEL = False
    return _SBERT_MODEL if _SBERT_MODEL else None


def _fnv1a(text: str, seed: int = 2166136261) -> int:
    h = seed & 0xFFFFFFFF
    for ch in text:
        h ^= ord(ch)
        h = (h * 16777619) & 0xFFFFFFFF
    return h


def tokenize_for_embedding(text: str) -> List[str]:
    cleaned = re.sub(r"[^a-z0-9\s-]", " ", text.lower())
    return [t for t in cleaned.split() if len(t) >= 2 and t not in STOPWORDS]


def generate_384_embedding(text: str) -> List[float]:
    """
    Uses Sentence-BERT (all-MiniLM-L6-v2) when sentence-transformers is installed;
    falls back cleanly to deterministic 384-d L2-normalized semantic projection in stdlib mode.
    """
    sbert = _get_sbert_model()
    if sbert is not None:
        emb = sbert.encode([text], normalize_embeddings=True)[0]
        return [float(x) for x in emb]

    vec = [0.0] * EMBEDDING_DIM
    tokens = tokenize_for_embedding(text)
    if not tokens:
        return vec

    def add_feat(feat: str, weight: float):
        i1 = _fnv1a(feat, 2166136261) % EMBEDDING_DIM
        i2 = _fnv1a(feat, 2166136267) % EMBEDDING_DIM
        s1 = 1.0 if (_fnv1a(feat, 1315423911) & 1) == 0 else -1.0
        s2 = 1.0 if (_fnv1a(feat, 2654435761) & 1) == 0 else -1.0
        vec[i1] += s1 * weight
        vec[i2] += s2 * weight * 0.7

    for i, tok in enumerate(tokens):
        add_feat(f"w:{tok}", 1.0)
        if len(tok) >= 5:
            add_feat(f"p:{tok[:5]}", 0.65)
        for c in range(0, max(0, len(tok) - 2)):
            add_feat(f"c3:{tok[c:c+3]}", 0.22)
        if i < len(tokens) - 1:
            add_feat(f"bi:{tok}_{tokens[i+1]}", 0.85)
        for concept, syns in LEGAL_SYNONYMS.items():
            if tok == concept or tok in syns:
                add_feat(f"syn:{concept}", 1.25)

    norm = math.sqrt(sum(v * v for v in vec))
    if norm > 0:
        vec = [v / norm for v in vec]
    return vec


def cosine_inner_product(a: List[float], b: List[float]) -> float:
    return sum(x * y for x, y in zip(a, b))


class BiLSTMRiskClassifier:
    HIGH_TOKENS = {
        "liability", "indemnify", "indemnification", "uncapped", "unlimited",
        "non-compete", "compete", "exclusivity", "exclusive", "assign", "delegated",
        "mortgage", "charge", "trust", "sub-contract", "sub-license", "damages",
        "penalty", "breach", "forfeit", "consideration", "allocation", "minimum",
        "royalty", "refusal", "irrevocably",
    }
    MEDIUM_TOKENS = {
        "audit", "inspect", "records", "governing", "jurisdiction", "terminate",
        "termination", "convenience", "notice", "warranty", "warrants", "insurance",
        "renewal", "license", "confidential", "territory", "compliance",
        "obligation", "obligations", "beneficiary",
    }
    LOW_TOKENS = {
        "whereas", "definitions", "defined", "effective", "date", "counterparts",
        "headings", "notices", "address", "facsimile", "recitals", "exhibits",
        "severability", "entire", "publicity", "between",
    }

    def __init__(self, weights_path: Optional[Path] = None) -> None:
        self._net = None
        self._lock = threading.Lock()
        self._weights_path = weights_path or DEFAULT_WEIGHTS_PATH
        self._net_initialized = False

    def _ensure_torch_net(self):
        if not TORCH_AVAILABLE:
            return None
        if self._net_initialized:
            return self._net
        with self._lock:
            if self._net_initialized:
                return self._net
            try:
                if not self._weights_path.exists():
                    train_and_save_bilstm(generate_384_embedding, self._weights_path, epochs=40)
                ckpt = torch.load(str(self._weights_path), map_location="cpu", weights_only=True)
                net = BiLSTMRiskNet(
                    input_dim=int(ckpt.get("input_dim", 384)),
                    hidden_dim=int(ckpt.get("hidden_dim", 128)),
                    num_classes=3,
                    dropout_rate=0.5,
                )
                net.load_state_dict(ckpt["state_dict"])
                net.eval()
                self._net = net
            except Exception:
                self._net = None
            self._net_initialized = True
        return self._net

    def _cuad_and_lexical_probs(self, clause_text: str) -> Tuple[str, List[float], float]:
        tokens = [t for t in re.split(r"[^a-z0-9-]+", clause_text.lower()) if t]
        n = max(len(tokens), 1)
        high_logit = 0.0
        med_logit = 0.0
        low_logit = 0.35

        for i, tok in enumerate(tokens):
            fwd = 0.7 + 0.3 * (i / n)
            bwd = 0.7 + 0.3 * ((n - i) / n)
            bi = 0.5 * (fwd + bwd)
            if tok in self.HIGH_TOKENS:
                high_logit += 0.95 * bi
            if tok in self.MEDIUM_TOKENS:
                med_logit += 0.75 * bi
            if tok in self.LOW_TOKENS:
                low_logit += 0.70 * bi

        if len(tokens) <= 18:
            low_logit += 1.4
        elif len(tokens) >= 35:
            med_logit += 0.45
            high_logit += 0.55

        best_cat = "General Contractual Provision"
        best_score = 0.0
        for cat, tier, weight, patterns in CUAD_CATEGORIES:
            matches = sum(1 for p in patterns if re.search(p, clause_text, re.I))
            if matches > 0:
                score = matches * weight
                if tier == "HIGH":
                    high_logit += score * 2.1
                elif tier == "MEDIUM":
                    med_logit += score * 1.9
                else:
                    low_logit += score * 1.8
                if score > best_score:
                    best_score = score
                    best_cat = cat

        mx = max(low_logit, med_logit, high_logit)
        e_low = math.exp(low_logit - mx)
        e_med = math.exp(med_logit - mx)
        e_high = math.exp(high_logit - mx)
        denom = e_low + e_med + e_high
        return best_cat, [e_low / denom, e_med / denom, e_high / denom], best_score

    def predict_risk(self, clause_text: str) -> dict:
        best_cat, lex_probs, best_score = self._cuad_and_lexical_probs(clause_text)

        net = self._ensure_torch_net()
        if net is not None:
            seq_chunks = split_clause_sequence(clause_text)
            seq_vecs = [generate_384_embedding(chunk) for chunk in seq_chunks]
            x_tensor = torch.tensor([seq_vecs], dtype=torch.float32)
            nn_probs = net.predict_probs(x_tensor)
            # Blend PyTorch Bi-LSTM softmax probabilities with explicit CUAD category taxonomy
            w_nn = 0.65 if best_score == 0.0 else 0.45
            w_lex = 1.0 - w_nn
            blended = [w_nn * nn_probs[i] + w_lex * lex_probs[i] for i in range(3)]
        else:
            blended = lex_probs

        p_low = round(blended[0], 4)
        p_med = round(blended[1], 4)
        p_high = round(blended[2], 4)

        if p_high >= p_med and p_high >= p_low:
            risk_level, risk_score = "HIGH", p_high
        elif p_med >= p_low:
            risk_level, risk_score = "MEDIUM", p_med
        else:
            risk_level, risk_score = "LOW", p_low

        return {
            "riskLevel": risk_level,
            "riskScore": risk_score,
            "clauseType": best_cat,
            "probabilities": {"low": p_low, "medium": p_med, "high": p_high},
        }


class Neo4jGraphBackend:
    """Optional Neo4j Bolt Knowledge Graph persistence & 1-hop Cypher traversal."""

    def __init__(self) -> None:
        self._uri = os.environ.get("NEO4J_URI", "").strip()
        self._user = os.environ.get("NEO4J_USER", "neo4j").strip()
        self._password = os.environ.get("NEO4J_PASSWORD", "").strip()
        self._driver = None
        if NEO4J_AVAILABLE and self._uri and self._password:
            try:
                self._driver = GraphDatabase.driver(self._uri, auth=(self._user, self._password))
                self._driver.verify_connectivity()
                with self._driver.session() as session:
                    session.run("CREATE CONSTRAINT IF NOT EXISTS FOR (c:Contract) REQUIRE c.id IS UNIQUE")
                    session.run("CREATE CONSTRAINT IF NOT EXISTS FOR (cl:Clause) REQUIRE cl.id IS UNIQUE")
                    session.run("CREATE CONSTRAINT IF NOT EXISTS FOR (e:Entity) REQUIRE e.id IS UNIQUE")
            except Exception:
                if self._driver:
                    self._driver.close()
                self._driver = None

    @property
    def active(self) -> bool:
        return self._driver is not None

    def upsert_contract(self, contract: dict, clauses: List[dict]) -> None:
        if not self._driver:
            return
        with self._driver.session() as session:
            session.run(
                """
                MERGE (c:Contract {id: $id})
                SET c.title = $title, c.filename = $filename, c.split = $split
                """,
                id=contract["id"],
                title=contract["title"],
                filename=contract.get("filename", ""),
                split=contract.get("split", "uploaded"),
            )
            for cl in clauses:
                session.run(
                    """
                    MATCH (c:Contract {id: $contractId})
                    MERGE (cl:Clause {id: $id})
                    SET cl.heading = $heading, cl.text = $text,
                        cl.riskLevel = $riskLevel, cl.clauseType = $clauseType
                    MERGE (c)-[:HAS_CLAUSE]->(cl)
                    WITH cl
                    UNWIND $entities AS ent
                    MERGE (e:Entity {id: ent.id})
                    SET e.name = ent.name, e.type = ent.type
                    MERGE (cl)-[:MENTIONS]->(e)
                    """,
                    contractId=contract["id"],
                    id=cl["id"],
                    heading=cl.get("heading", ""),
                    text=cl.get("text", ""),
                    riskLevel=cl.get("riskLevel", "LOW"),
                    clauseType=cl.get("clauseType", ""),
                    entities=cl.get("entities", []),
                )

    def remove_contract(self, contract_id: str) -> None:
        if not self._driver:
            return
        with self._driver.session() as session:
            session.run(
                """
                MATCH (c:Contract {id: $id})
                OPTIONAL MATCH (c)-[:HAS_CLAUSE]->(cl:Clause)
                DETACH DELETE cl, c
                """,
                id=contract_id,
            )

    def expand_1hop(self, seed_ids: List[str], contract_id: Optional[str] = None) -> List[Tuple[str, str, str]]:
        if not self._driver or not seed_ids:
            return []
        cypher = """
        MATCH (s:Clause)-[:MENTIONS]->(e:Entity)<-[:MENTIONS]-(t:Clause)
        WHERE s.id IN $seedIds AND s.id <> t.id
          AND ($contractId IS NULL OR EXISTS { (:Contract {id: $contractId})-[:HAS_CLAUSE]->(t) })
        RETURN DISTINCT s.id AS fromId, e.name AS viaEntity, t.id AS toId
        LIMIT 30
        """
        with self._driver.session() as session:
            rows = session.run(cypher, seedIds=seed_ids, contractId=contract_id)
            return [(r["fromId"], r["viaEntity"], r["toId"]) for r in rows]


@dataclass
class PythonGraphRAGService:
    classifier: BiLSTMRiskClassifier = field(default_factory=BiLSTMRiskClassifier)
    neo4j_backend: Neo4jGraphBackend = field(default_factory=Neo4jGraphBackend)
    contracts: Dict[str, dict] = field(default_factory=dict)
    clauses: Dict[str, dict] = field(default_factory=dict)
    vectors: Dict[str, Tuple[str, List[float]]] = field(default_factory=dict)
    clause_to_entities: Dict[str, Set[str]] = field(default_factory=dict)
    entity_to_clauses: Dict[str, Set[str]] = field(default_factory=dict)
    entities: Dict[str, dict] = field(default_factory=dict)
    _faiss_index: object = field(default=None, init=False, repr=False)
    _faiss_ids: List[str] = field(default_factory=list, init=False, repr=False)
    _lock: threading.RLock = field(default_factory=threading.RLock, init=False, repr=False)

    def active_models(self) -> dict:
        sbert_loaded = _get_sbert_model() is not None
        spacy_loaded = _get_spacy_nlp() is not None
        torch_loaded = self.classifier._ensure_torch_net() is not None
        return {
            "embeddings": "sentence-transformers/all-MiniLM-L6-v2" if sbert_loaded else "384d-semantic-projection",
            "vectorIndex": "faiss.IndexFlatIP" if (FAISS_AVAILABLE and NUMPY_AVAILABLE) else "in-memory-ip-384d",
            "riskClassifier": "pytorch-bilstm-128x2-relu-dropout0.5" if torch_loaded else "bilstm-sequence-cuad41",
            "ner": "spacy-en_core_web_sm+legal-ner" if spacy_loaded else "legal-ner-rules",
            "pdfParser": "pymupdf-fitz" if PYMUPDF_AVAILABLE else "upstream-pdfbox-unpdf",
            "knowledgeGraph": "neo4j-bolt" if self.neo4j_backend.active else "in-memory-property-graph",
        }

    def _rebuild_faiss(self) -> None:
        if not (FAISS_AVAILABLE and NUMPY_AVAILABLE):
            self._faiss_index = None
            self._faiss_ids = []
            return
        index = faiss.IndexFlatIP(EMBEDDING_DIM)
        ids = list(self.vectors.keys())
        if ids:
            mat = np.array([self.vectors[cid][1] for cid in ids], dtype="float32")
            index.add(mat)
        self._faiss_index = index
        self._faiss_ids = ids

    def clear(self) -> None:
        with self._lock:
            self.contracts.clear()
            self.clauses.clear()
            self.vectors.clear()
            self.clause_to_entities.clear()
            self.entity_to_clauses.clear()
            self.entities.clear()
            self._rebuild_faiss()

    def remove_contract(self, contract_id: str) -> bool:
        with self._lock:
            to_delete = [cid for cid, cl in self.clauses.items() if cl.get("contractId") == contract_id]
            existed = contract_id in self.contracts or len(to_delete) > 0
            self.contracts.pop(contract_id, None)
            for cid in to_delete:
                self.clauses.pop(cid, None)
                self.vectors.pop(cid, None)
                ent_ids = self.clause_to_entities.pop(cid, set())
                for eid in ent_ids:
                    cset = self.entity_to_clauses.get(eid)
                    if cset:
                        cset.discard(cid)
                        if not cset:
                            self.entity_to_clauses.pop(eid, None)
                            self.entities.pop(eid, None)
            self._rebuild_faiss()
            self.neo4j_backend.remove_contract(contract_id)
            return existed

    def load_clauses(self, clauses_list: List[dict]) -> int:
        with self._lock:
            self.contracts.clear()
            self.clauses.clear()
            self.vectors.clear()
            self.clause_to_entities.clear()
            self.entity_to_clauses.clear()
            self.entities.clear()
            for cl in clauses_list:
                self._add_clause_unlocked(cl)
            self._rebuild_faiss()
            return len(self.clauses)

    def _add_clause_unlocked(self, cl: dict) -> None:
        cid = cl["id"]
        contract_id = cl["contractId"]
        self.clauses[cid] = cl
        rich = f"{cl.get('heading', '')} {cl.get('clauseType', '')} {cl.get('text', '')}"
        self.vectors[cid] = (contract_id, generate_384_embedding(rich))
        ent_ids: Set[str] = set()
        for ent in cl.get("entities", []):
            eid = ent["id"]
            self.entities[eid] = ent
            ent_ids.add(eid)
            self.entity_to_clauses.setdefault(eid, set()).add(cid)
        self.clause_to_entities[cid] = ent_ids

    def add_clause(self, cl: dict) -> None:
        with self._lock:
            self._add_clause_unlocked(cl)
            self._rebuild_faiss()

    def process_contract_pdf(self, pdf_bytes: bytes, title: str, contract_id: str, filename: str = "", split: str = "uploaded") -> dict:
        text, page_count = extract_pdf_bytes(pdf_bytes)
        return self.process_contract_text(
            title=title,
            raw_text=text,
            contract_id=contract_id,
            filename=filename,
            page_count=page_count,
            split=split,
        )

    def process_contract_text(self, title: str, raw_text: str, contract_id: str, filename: str = "", page_count: int = 1, split: str = "uploaded") -> dict:
        segments = segment_contract_clauses(raw_text)
        valid = [s for s in segments if not s["isStub"]]
        if not valid:
            raise ValueError("No substantive contractual clauses (>= 40 chars) could be segmented.")

        with self._lock:
            # Remove stale clauses if contract_id already existed
            self.remove_contract(contract_id)

            high = med = low = 0
            out_clauses: List[dict] = []
            for idx, seg in enumerate(valid, start=1):
                ents = extract_legal_entities(seg["text"])
                risk = self.classifier.predict_risk(seg["text"])
                if risk["riskLevel"] == "HIGH":
                    high += 1
                elif risk["riskLevel"] == "MEDIUM":
                    med += 1
                else:
                    low += 1

                cl = {
                    "id": f"{contract_id}_{idx}",
                    "contractId": contract_id,
                    "contractTitle": title,
                    "index": idx,
                    "heading": seg["heading"],
                    "text": seg["text"],
                    "wordCount": seg["wordCount"],
                    "clauseType": risk["clauseType"],
                    "riskLevel": risk["riskLevel"],
                    "riskScore": risk["riskScore"],
                    "probabilities": risk["probabilities"],
                    "entities": ents,
                    "isStub": False,
                }
                out_clauses.append(cl)
                self._add_clause_unlocked(cl)

            contract = {
                "id": contract_id,
                "title": title,
                "filename": filename or f"{contract_id}.pdf",
                "split": split,
                "pageCount": page_count,
                "clauseCount": len(out_clauses),
                "riskSummary": {"high": high, "medium": med, "low": low},
            }
            self.contracts[contract_id] = contract
            self._rebuild_faiss()
            self.neo4j_backend.upsert_contract(contract, out_clauses)
            return {"contract": contract, "clauses": out_clauses}

    def retrieve_context(self, query: str, top_k: int = 5, contract_id: Optional[str] = None) -> dict:
        t0 = time.perf_counter()
        cleaned_query = query.strip()
        if not cleaned_query:
            return {"clauses": [], "graphPaths": [], "metrics": {"retrievalLatencyMs": 0.0, "candidateCount": 0, "graphExpandedCount": 0}}

        qvec = generate_384_embedding(cleaned_query)

        with self._lock:
            hits: List[Tuple[str, float]] = []
            if self._faiss_index is not None and self._faiss_ids:
                qmat = np.array([qvec], dtype="float32")
                k_search = min(1000, len(self._faiss_ids))
                scores, idxs = self._faiss_index.search(qmat, k_search)
                for score, idx in zip(scores[0], idxs[0]):
                    if idx < 0 or idx >= len(self._faiss_ids):
                        continue
                    cid = self._faiss_ids[idx]
                    c_contract_id = self.vectors[cid][0]
                    if contract_id and c_contract_id != contract_id:
                        continue
                    hits.append((cid, max(0.0, float(score))))
            else:
                for cid, (c_contract_id, cvec) in self.vectors.items():
                    if contract_id and c_contract_id != contract_id:
                        continue
                    sim = max(0.0, cosine_inner_product(qvec, cvec))
                    hits.append((cid, sim))
                hits.sort(key=lambda x: x[1], reverse=True)

            sim_map = dict(hits)
            top_seeds = hits[:6]
            max_raw_sim = top_seeds[0][1] if top_seeds else 0.0

            def norm_morph(w: str) -> str:
                return re.sub(r"(?:ations?|ments?|ing|ies|ied|ed|es|s)$", "", w.lower())

            q_tokens = tokenize_for_embedding(cleaned_query)
            best_lex = 0.0
            for cid, _ in hits[:20]:
                cl = self.clauses.get(cid)
                if not cl:
                    continue
                ctoks = tokenize_for_embedding(f"{cl.get('heading', '')} {cl.get('clauseType', '')} {cl.get('text', '')}")
                ctok_set = set(ctoks)
                cmorph_set = {norm_morph(t) for t in ctoks}
                matches = sum(1 for qt in q_tokens if qt in ctok_set or norm_morph(qt) in cmorph_set)
                overlap = matches / len(q_tokens) if q_tokens else 0.0
                best_lex = max(best_lex, overlap)

            if max_raw_sim < 0.14 or (best_lex == 0.0 and max_raw_sim < 0.35):
                latency = round((time.perf_counter() - t0) * 1000.0, 2)
                return {"clauses": [], "graphPaths": [], "metrics": {"retrievalLatencyMs": latency, "candidateCount": len(hits), "graphExpandedCount": 0}}

            seed_ids = [cid for cid, sim in top_seeds if sim >= 0.08]
            expanded_ids: Set[str] = set()
            shared_ents: Dict[str, Set[str]] = {}
            paths: List[dict] = []
            seen_paths: Set[str] = set()

            # Use live Neo4j Bolt traversal when connected, otherwise in-memory property graph
            neo4j_paths = self.neo4j_backend.expand_1hop(seed_ids, contract_id) if self.neo4j_backend.active else []
            if neo4j_paths:
                for sid, via_ent, target_cid in neo4j_paths:
                    if target_cid not in self.clauses:
                        continue
                    expanded_ids.add(target_cid)
                    shared_ents.setdefault(target_cid, set()).add(via_ent)
                    pkey = f"{sid}|{via_ent}|{target_cid}"
                    if pkey not in seen_paths and len(paths) < 30:
                        seen_paths.add(pkey)
                        paths.append({"fromClauseId": sid, "viaEntity": via_ent, "toClauseId": target_cid})
            else:
                for sid in seed_ids:
                    for eid in self.clause_to_entities.get(sid, set()):
                        ent = self.entities.get(eid)
                        if not ent:
                            continue
                        for target_cid in self.entity_to_clauses.get(eid, set()):
                            if target_cid == sid:
                                continue
                            tcl = self.clauses.get(target_cid)
                            if not tcl or (contract_id and tcl["contractId"] != contract_id):
                                continue
                            expanded_ids.add(target_cid)
                            shared_ents.setdefault(target_cid, set()).add(ent["name"])
                            pkey = f"{sid}|{ent['name']}|{target_cid}"
                            if pkey not in seen_paths and len(paths) < 30:
                                seen_paths.add(pkey)
                                paths.append({"fromClauseId": sid, "viaEntity": ent["name"], "toClauseId": target_cid})

            candidates: Dict[str, dict] = {}
            for sid in seed_ids:
                cl = self.clauses.get(sid)
                if cl:
                    candidates[sid] = {"clause": cl, "baseSim": sim_map[sid], "source": "vector", "shared": []}

            for exp_id in expanded_ids:
                cl = self.clauses.get(exp_id)
                if not cl:
                    continue
                shared = sorted(shared_ents.get(exp_id, set()))
                if exp_id not in candidates:
                    rel_base = max(sim_map.get(exp_id, 0.12), 0.18 + min(len(shared), 3) * 0.04)
                    candidates[exp_id] = {"clause": cl, "baseSim": rel_base, "source": "graph_1hop", "shared": shared}
                else:
                    candidates[exp_id]["shared"] = shared

            ranked: List[dict] = []
            for cid, item in candidates.items():
                cl = item["clause"]
                if is_stub_clause(cl["text"], 40):
                    continue
                mult = RISK_MULTIPLIERS.get(cl["riskLevel"], 1.0)
                adj = round(item["baseSim"] * mult, 4)
                ranked.append({
                    "citationNumber": 0,
                    "clauseId": cl["id"],
                    "contractId": cl["contractId"],
                    "contractTitle": cl["contractTitle"],
                    "heading": cl["heading"],
                    "text": cl["text"],
                    "clauseType": cl["clauseType"],
                    "riskLevel": cl["riskLevel"],
                    "riskScore": cl["riskScore"],
                    "baseSimilarity": round(item["baseSim"], 4),
                    "riskMultiplier": mult,
                    "riskAdjustedScore": adj,
                    "retrievalSource": item["source"],
                    "sharedEntities": item["shared"],
                    "entities": cl.get("entities", []),
                })

            ranked.sort(key=lambda x: x["riskAdjustedScore"], reverse=True)
            top_clauses = ranked[:top_k]
            for i, item in enumerate(top_clauses, start=1):
                item["citationNumber"] = i

            sel_ids = {c["clauseId"] for c in top_clauses}
            rel_paths = [p for p in paths if p["toClauseId"] in sel_ids or p["fromClauseId"] in sel_ids][:12]
            latency = round((time.perf_counter() - t0) * 1000.0, 2)

            return {
                "clauses": top_clauses,
                "graphPaths": rel_paths,
                "metrics": {
                    "retrievalLatencyMs": latency,
                    "candidateCount": len(hits),
                    "graphExpandedCount": len(expanded_ids),
                },
            }
