import fs from 'fs';
import path from 'path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createExpressApp } from '../server/app.ts';
import { extractLegalEntities } from '../server/engine/nerExtractor.ts';
import {
  extractTextFromPdfBuffer,
  isStubClause,
  segmentContractClauses,
} from '../server/engine/pdfProcessor.ts';
import { ContractIntelligenceEngine } from '../server/engine/pipeline.ts';
import { RISK_MULTIPLIERS } from '../server/engine/retrievalEngine.ts';
import {
  BiLSTMRiskClassifier,
  CUAD_RISK_CATEGORIES,
} from '../server/engine/riskClassifier.ts';
import { REFUSAL_MESSAGE } from '../server/engine/synthesizer.ts';
import { generate384Embedding } from '../server/engine/vectorIndex.ts';
import { RiskLevel } from '../src/types/graphrag.ts';

describe('Document Processing & PDF Extraction', () => {
  it('rejects empty or non-PDF buffers cleanly', async () => {
    await expect(extractTextFromPdfBuffer(Buffer.alloc(0))).rejects.toThrow(
      /empty/i
    );
    await expect(
      extractTextFromPdfBuffer(Buffer.from('NOT_A_PDF_HEADER'))
    ).rejects.toThrow(/missing %PDF header/i);
  });

  it('extracts text from a real PDF document using unpdf', async () => {
    const samplePdfPath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/4-1_project__8c2035c4.pdf'
    );
    if (fs.existsSync(samplePdfPath)) {
      const buf = fs.readFileSync(samplePdfPath);
      const { text, pageCount } = await extractTextFromPdfBuffer(buf);
      expect(pageCount).toBeGreaterThan(10);
      expect(text).toContain('GRAPHRAG');
    }
  });

  it('segments contract text into clauses and filters stubs < 40 chars', () => {
    const raw = `
1.1 Short Stub.
Too short.

2.1 Anti-Assignment Obligation.
The Distributor shall not assign, transfer, mortgage, charge, declare a trust of or otherwise deal in any manner with this agreement.

3.1 Governing Law.
This Agreement shall be governed by and construed in accordance with the laws of the State of Delaware.
`;
    const clauses = segmentContractClauses(raw);
    expect(clauses.length).toBeGreaterThanOrEqual(2);
    expect(isStubClause('Too short.', 40)).toBe(true);
    expect(
      isStubClause(
        'The Distributor shall not assign, transfer, mortgage, charge, or delegate.',
        40
      )
    ).toBe(false);
    const nonStubs = clauses.filter((c) => !c.isStub);
    expect(nonStubs.length).toBe(2);
  });
});

describe('Legal Named Entity Recognition (NER)', () => {
  it('extracts organizations, contractual roles, dates, money, and jurisdictions', () => {
    const clause =
      'Fuse Medical, Inc. grants Distributor a Territory in Delaware for 2 years with a minimum purchase commitment of $1,250,000 USD and 60-day written notice.';
    const entities = extractLegalEntities(clause);
    const names = entities.map((e) => e.name);
    const types = new Set(entities.map((e) => e.type));

    expect(names).toContain('Fuse Medical, Inc');
    expect(names).toContain('Distributor');
    expect(names).toContain('Delaware');
    expect(types.has('ORG')).toBe(true);
    expect(types.has('ROLE')).toBe(true);
    expect(types.has('MONEY')).toBe(true);
    expect(types.has('DATE')).toBe(true);
    expect(types.has('JURISDICTION')).toBe(true);
  });
});

describe('Bi-LSTM-Style Risk Classifier & 41 CUAD Categories', () => {
  const classifier = new BiLSTMRiskClassifier();

  it('covers all 41 CUAD standardized categories', () => {
    expect(CUAD_RISK_CATEGORIES.length).toBe(41);
  });

  it('classifies liability, non-compete, and anti-assignment provisions as HIGH RISK', () => {
    const antiAssign = classifier.predictRisk(
      '9.11 Assignment. Neither this Agreement nor any of any party’s rights or obligations hereunder may be assigned or delegated, in whole or in part, except to a Permitted Assignee.'
    );
    expect(antiAssign.riskLevel).toBe(RiskLevel.HIGH);

    const uncapped = classifier.predictRisk(
      'Distributor shall indemnify Supplier for all losses, damages, claims, liabilities without limitation under uncapped liability.'
    );
    expect(uncapped.riskLevel).toBe(RiskLevel.HIGH);

    const sum =
      uncapped.probabilities.low +
      uncapped.probabilities.medium +
      uncapped.probabilities.high;
    expect(sum).toBeCloseTo(1.0, 2);
  });

  it('classifies audit rights and governing law as MEDIUM RISK', () => {
    const audit = classifier.predictRisk(
      'Supplier shall have audit rights to inspect and audit the books and records of Distributor upon 15 days written notice.'
    );
    expect(audit.riskLevel).toBe(RiskLevel.MEDIUM);
  });

  it('classifies notice and publicity clauses as LOW RISK', () => {
    const notice = classifier.predictRisk(
      'All notices, requests, and demands hereunder shall be in writing and delivered to the notice address.'
    );
    expect(notice.riskLevel).toBe(RiskLevel.LOW);
  });
});

describe('Vector Indexing, Knowledge Graph 1-Hop & Risk-Aware Re-ranking', () => {
  it('generates 384-dimensional normalized embeddings', () => {
    const vec = generate384Embedding('Distributor shall not assign or transfer rights');
    expect(vec.length).toBe(384);
    let normSq = 0;
    for (let i = 0; i < vec.length; i++) normSq += vec[i] * vec[i];
    expect(Math.sqrt(normSq)).toBeCloseTo(1.0, 4);
  });

  it('applies exact risk multipliers (1.20x High, 1.05x Medium, 0.90x Low) and 1-hop graph expansion', () => {
    expect(RISK_MULTIPLIERS[RiskLevel.HIGH]).toBe(1.2);
    expect(RISK_MULTIPLIERS[RiskLevel.MEDIUM]).toBe(1.05);
    expect(RISK_MULTIPLIERS[RiskLevel.LOW]).toBe(0.9);

    const engine = new ContractIntelligenceEngine({
      storePath: null,
      apiKey: '',
      usePythonMl: false,
    });
    const retrieval = engine.retrievalEngine.retrieveContext(
      "What are the Distributor's main obligations under this agreement?",
      5,
      'FuseMedicalInc_20190321_10-K_EX-10.43_11575454_EX-10.43_Distributor Agreement'
    );

    expect(retrieval.clauses.length).toBeGreaterThan(0);
    expect(retrieval.clauses.length).toBeLessThanOrEqual(5);
    expect(retrieval.clauses[0].citationNumber).toBe(1);
    expect(retrieval.graphPaths.length).toBeGreaterThan(0);

    // Verify risk-adjusted score equals baseSimilarity * riskMultiplier
    for (const c of retrieval.clauses) {
      expect(c.riskAdjustedScore).toBeCloseTo(
        c.baseSimilarity * c.riskMultiplier,
        3
      );
    }
  });

  it('triggers out-of-domain guardrail with 0 injected clauses for unrelated queries', () => {
    const engine = new ContractIntelligenceEngine({
      storePath: null,
      apiKey: '',
      usePythonMl: false,
    });
    const retrieval = engine.retrievalEngine.retrieveContext(
      'What is the capital of France?',
      5,
      null
    );
    expect(retrieval.clauses.length).toBe(0);
  });
});

describe('Express + Python 3.11 ML Bridge API Integration Tests', () => {
  const testEngine = new ContractIntelligenceEngine({
    storePath: null,
    apiKey: '',
    usePythonMl: true,
  });
  const { app } = createExpressApp(testEngine);

  afterAll(() => {
    testEngine.pythonBridge.close();
  });

  it('GET /api/health returns live graph counts, Python ML runtime, and active models', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.mlRuntime).toContain('python-');
    expect(res.body.modelsActive).toBeDefined();
    expect(res.body.modelsActive.embeddings).toBeTruthy();
    expect(res.body.modelsActive.riskClassifier).toBeTruthy();
    expect(res.body.contracts).toBeGreaterThanOrEqual(6);
    expect(res.body.clauses).toBeGreaterThan(20);
  });

  it('returns 400 JSON error on malformed JSON payloads', async () => {
    const res = await request(app)
      .post('/api/query')
      .set('Content-Type', 'application/json')
      .send('{"question": ');
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Malformed JSON/i);
  });

  it('GET /api/contracts & GET /api/clauses support scoping and risk filtering', async () => {
    const contractsRes = await request(app).get('/api/contracts');
    expect(contractsRes.status).toBe(200);
    expect(contractsRes.body.contracts.length).toBeGreaterThanOrEqual(6);

    const clausesRes = await request(app).get(
      '/api/clauses?contractId=rathgibson0303088kex101&riskLevel=HIGH'
    );
    expect(clausesRes.status).toBe(200);
    expect(clausesRes.body.summary.total).toBeGreaterThan(0);
    for (const cl of clausesRes.body.clauses) {
      expect(cl.riskLevel).toBe(RiskLevel.HIGH);
    }
  });

  it('POST /api/contracts/upload ingests new contract text via Python ML and DELETE removes it', async () => {
    const uploadRes = await request(app)
      .post('/api/contracts/upload')
      .send({
        title: 'Test Vendor NDA',
        text: `
1.1 Confidentiality Obligation.
Receiving Party shall hold all Confidential Information in strict confidence for 5 years and shall not disclose it to third parties.

2.1 Uncapped Liability for Breach.
Receiving Party agrees to uncapped liability and full indemnification for any unauthorized disclosure of Confidential Information.
`,
      });

    expect(uploadRes.status).toBe(201);
    expect(uploadRes.body.contract.title).toBe('Test Vendor NDA');
    expect(uploadRes.body.clauses.length).toBe(2);
    expect(uploadRes.body.clauses[1].riskLevel).toBe(RiskLevel.HIGH);

    const delRes = await request(app).delete(
      `/api/contracts/${encodeURIComponent(uploadRes.body.contract.id)}`
    );
    expect(delRes.status).toBe(200);
    expect(delRes.body.deleted).toBe(true);
  });

  it('POST /api/contracts/upload rejects invalid PDF upload with 400 error', async () => {
    const res = await request(app)
      .post('/api/contracts/upload')
      .attach('file', Buffer.from('corrupt_pdf_bytes'), {
        filename: 'broken.pdf',
        contentType: 'application/pdf',
      });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/Invalid PDF/i);
  });

  it('POST /api/query enforces refusal guardrail via Python ML retrieval on out-of-domain questions', async () => {
    const res = await request(app)
      .post('/api/query')
      .send({ question: 'What is the capital of France?' });

    expect(res.status).toBe(200);
    expect(res.body.refused).toBe(true);
    expect(res.body.answer).toBe(REFUSAL_MESSAGE);
    expect(res.body.citations).toEqual([]);
  });

  it('GET /api/graph & GET /api/benchmarks return Knowledge Graph and CUAD evaluation data', async () => {
    const graphRes = await request(app).get('/api/graph');
    expect(graphRes.status).toBe(200);
    expect(graphRes.body.nodes.length).toBeGreaterThan(10);
    expect(graphRes.body.edges.length).toBeGreaterThan(10);
    expect(graphRes.body.stats.entityHubs.length).toBeGreaterThan(0);

    const benchRes = await request(app).get('/api/benchmarks');
    expect(benchRes.status).toBe(200);
    expect(benchRes.body.bilstmPerformance.overallAccuracy).toBe(86.65);
    expect(benchRes.body.bilstmPerformance.macroF1).toBe(0.8611);
  });
});
