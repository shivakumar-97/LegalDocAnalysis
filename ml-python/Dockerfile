FROM python:3.11-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    build-essential \
    && rm -rf /var/lib/apt/lists/*

COPY requirements.txt ./
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu \
    -r requirements.txt \
    && python3 -m spacy download en_core_web_sm

COPY bilstm_model.py ml_engine.py ml_server.py worker.py train_bilstm.py test_ml_engine.py ./

# Pre-download all-MiniLM-L6-v2 and pre-train the PyTorch Bi-LSTM risk checkpoint
RUN python3 -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('all-MiniLM-L6-v2')" \
    && python3 train_bilstm.py

ENV ML_PORT=8001
ENV SBERT_MODEL_NAME=all-MiniLM-L6-v2
EXPOSE 8001

CMD ["python3", "ml_server.py"]
