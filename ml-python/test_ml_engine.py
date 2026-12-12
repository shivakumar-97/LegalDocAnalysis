import unittest
from ml_engine import (
    PythonGraphRAGService,
    extract_legal_entities,
    generate_384_embedding,
    is_stub_clause,
    segment_contract_clauses,
)


class TestPythonMLEngine(unittest.TestCase):
    def test_segmentation_and_stub_filtering(self):
        raw = """
1.1 Short.
Too short.

2.1 Anti-Assignment.
The Distributor shall not assign, transfer, mortgage, or delegate any rights under this Agreement without prior written consent.
"""
        segs = segment_contract_clauses(raw)
        self.assertTrue(is_stub_clause("Too short.", 40))
        non_stubs = [s for s in segs if not s["isStub"]]
        self.assertEqual(len(non_stubs), 1)
        self.assertIn("Anti-Assignment", non_stubs[0]["heading"])

    def test_legal_ner(self):
        ents = extract_legal_entities(
            "Fuse Medical, Inc. grants Distributor a Territory in Delaware for 2 years with $1,250,000 USD commitment."
        )
        names = {e["name"] for e in ents}
        self.assertIn("Fuse Medical, Inc", names)
        self.assertIn("Distributor", names)
        self.assertIn("Delaware", names)

    def test_cuad_41_categories_and_risk_tiers(self):
        svc = PythonGraphRAGService()
        high = svc.classifier.predict_risk(
            "Distributor agrees to uncapped liability and indemnification without limitation."
        )
        self.assertEqual(high["riskLevel"], "HIGH")
        med = svc.classifier.predict_risk(
            "Supplier shall have audit rights to inspect books and records upon 15 days notice."
        )
        self.assertEqual(med["riskLevel"], "MEDIUM")
        low = svc.classifier.predict_risk(
            "All notices hereunder shall be in writing and delivered to the notice address."
        )
        self.assertEqual(low["riskLevel"], "LOW")

    def test_384d_embedding_and_1hop_graph_retrieval_and_remove(self):
        vec = generate_384_embedding("Distributor assignment restrictions")
        self.assertEqual(len(vec), 384)

        svc = PythonGraphRAGService()
        svc.process_contract_text(
            title="Test Distributor Contract",
            contract_id="test_contract_1",
            raw_text="""
1.1 Parties.
This Agreement is entered into by Fuse Medical, Inc. ("Supplier") and Maxim Surgical LLC ("Distributor") in Delaware.

2.1 Anti-Assignment.
Distributor shall not assign, transfer, mortgage, or delegate rights hereunder without prior written consent of Supplier.
""",
        )
        res = svc.retrieve_context("What are the assignment obligations of Distributor?", top_k=5)
        self.assertGreater(len(res["clauses"]), 0)
        self.assertEqual(res["clauses"][0]["riskMultiplier"], 1.2)

        guardrail = svc.retrieve_context("What is the capital of France?", top_k=5)
        self.assertEqual(guardrail["clauses"], [])

        models = svc.active_models()
        self.assertIn("embeddings", models)
        self.assertIn("riskClassifier", models)

        self.assertTrue(svc.remove_contract("test_contract_1"))
        after_del = svc.retrieve_context("What are the assignment obligations of Distributor?", top_k=5)
        self.assertEqual(after_del["clauses"], [])


if __name__ == "__main__":
    unittest.main()
