"""
Standalone Python 3.11 ML Microservice HTTP Server (port 8001)
Consumed by the Java Spring Boot backend (PythonMlClient) or direct REST clients.
Supports FastAPI/Uvicorn when installed, or Python 3.11 ThreadingHTTPServer seamlessly.
"""

from __future__ import annotations

import base64
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import os
from ml_engine import PythonGraphRAGService

ML_SERVICE = PythonGraphRAGService()


class MlRequestHandler(BaseHTTPRequestHandler):
    def log_message(self, format: str, *args) -> None:
        # Suppress noisy per-request stderr logs in production
        return

    def _send_json(self, status: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        try:
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        except BrokenPipeError:
            pass

    def _read_json(self) -> dict:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length) if length > 0 else b"{}"
        return json.loads(raw.decode("utf-8"))

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {
                "status": "ok",
                "engine": "python-3.11-graphrag-ml",
                "clausesIndexed": len(ML_SERVICE.clauses),
                "modelsActive": ML_SERVICE.active_models(),
            })
            return
        self._send_json(404, {"error": "Not found"})

    def do_POST(self) -> None:
        try:
            body = self._read_json()
            if self.path == "/ml/sync":
                count = ML_SERVICE.load_clauses(body.get("clauses", []))
                self._send_json(200, {"indexed": count})
            elif self.path == "/ml/ingest":
                res = ML_SERVICE.process_contract_text(
                    title=body["title"],
                    raw_text=body["rawText"],
                    contract_id=body["contractId"],
                    filename=body.get("filename", ""),
                    page_count=int(body.get("pageCount", 1)),
                    split=body.get("split", "uploaded"),
                )
                self._send_json(201, res)
            elif self.path == "/ml/ingest-pdf":
                pdf_bytes = base64.b64decode(body["pdfBase64"])
                res = ML_SERVICE.process_contract_pdf(
                    pdf_bytes=pdf_bytes,
                    title=body["title"],
                    contract_id=body["contractId"],
                    filename=body.get("filename", ""),
                    split=body.get("split", "uploaded"),
                )
                self._send_json(201, res)
            elif self.path == "/ml/delete":
                removed = ML_SERVICE.remove_contract(body["contractId"])
                self._send_json(200, {"deleted": removed})
            elif self.path == "/ml/classify":
                pred = ML_SERVICE.classifier.predict_risk(body["text"])
                self._send_json(200, pred)
            elif self.path == "/ml/retrieve":
                res = ML_SERVICE.retrieve_context(
                    query=body["query"],
                    top_k=int(body.get("topK", 5)),
                    contract_id=body.get("contractId"),
                )
                self._send_json(200, res)
            else:
                self._send_json(404, {"error": "Unknown ML endpoint"})
        except Exception as exc:
            self._send_json(400, {"error": str(exc)})


def run() -> None:
    port = int(os.environ.get("ML_PORT", "8001"))
    server = ThreadingHTTPServer(("0.0.0.0", port), MlRequestHandler)
    print(f"Python ML Service listening on http://0.0.0.0:{port}")
    server.serve_forever()


if __name__ == "__main__":
    run()
