"""
Persistent JSON-line stdin/stdout worker bridging Node/Java callers to Python 3.11 ML engine.
Commands:
  {"id": "...", "op": "ping"}
  {"id": "...", "op": "sync_clauses", "clauses": [...]}
  {"id": "...", "op": "ingest_text", "contractId": "...", "title": "...", "rawText": "...", "filename": "...", "pageCount": 1, "split": "uploaded"}
  {"id": "...", "op": "delete_contract", "contractId": "..."}
  {"id": "...", "op": "classify", "text": "..."}
  {"id": "...", "op": "retrieve", "query": "...", "topK": 5, "contractId": null}
"""

import json
import sys
from ml_engine import PythonGraphRAGService

service = PythonGraphRAGService()


def handle_request(req: dict) -> dict:
    op = req.get("op")
    if op == "ping":
        return {
            "ok": True,
            "runtime": f"python-{sys.version.split()[0]}",
            "modelsActive": service.active_models(),
        }
    if op == "sync_clauses":
        count = service.load_clauses(req.get("clauses", []))
        return {"ok": True, "indexed": count}
    if op == "ingest_text":
        res = service.process_contract_text(
            title=req["title"],
            raw_text=req["rawText"],
            contract_id=req["contractId"],
            filename=req.get("filename", ""),
            page_count=int(req.get("pageCount", 1)),
            split=req.get("split", "uploaded"),
        )
        return {"ok": True, **res}
    if op == "delete_contract":
        removed = service.remove_contract(req["contractId"])
        return {"ok": True, "deleted": removed}
    if op == "classify":
        pred = service.classifier.predict_risk(req["text"])
        return {"ok": True, "result": pred}
    if op == "retrieve":
        out = service.retrieve_context(
            query=req["query"],
            top_k=int(req.get("topK", 5)),
            contract_id=req.get("contractId"),
        )
        return {"ok": True, **out}
    return {"ok": False, "error": f"Unknown operation: {op}"}


def main() -> None:
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        req_id = None
        try:
            req = json.loads(line)
            req_id = req.get("id")
            resp = handle_request(req)
        except Exception as exc:
            resp = {"ok": False, "error": str(exc)}
        resp["id"] = req_id
        sys.stdout.write(json.dumps(resp) + "\n")
        sys.stdout.flush()


if __name__ == "__main__":
    main()
