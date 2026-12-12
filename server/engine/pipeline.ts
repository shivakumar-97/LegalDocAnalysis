import fs from 'fs';
import path from 'path';
import {
  RiskLevel,
  type BenchmarkReport,
  type Clause,
  type Contract,
  type QueryResponse,
} from '../../src/types/graphrag.ts';
import { CUAD_BENCHMARK_BASE, CUAD_SEED_CONTRACTS } from '../data/cuadSeed.ts';
import { KnowledgeGraphStore } from './knowledgeGraph.ts';
import { extractLegalEntities } from './nerExtractor.ts';
import { extractTextFromPdfBuffer, segmentContractClauses } from './pdfProcessor.ts';
import { PythonMlBridge } from './pythonBridge.ts';
import { GraphRAGRetrievalEngine } from './retrievalEngine.ts';
import { BiLSTMRiskClassifier } from './riskClassifier.ts';
import { GraphRAGSynthesizer } from './synthesizer.ts';
import { FAISSVectorIndex } from './vectorIndex.ts';

interface PersistedStore {
  contracts: Contract[];
  clauses: Clause[];
}

export class ContractIntelligenceEngine {
  public readonly graphStore = new KnowledgeGraphStore();
  public readonly vectorIndex = new FAISSVectorIndex();
  public readonly riskClassifier = new BiLSTMRiskClassifier();
  public readonly retrievalEngine: GraphRAGRetrievalEngine;
  public readonly synthesizer: GraphRAGSynthesizer;
  public readonly pythonBridge = new PythonMlBridge();
  private readonly usePythonMl: boolean;
  private readonly storePath: string | null;

  constructor(options?: { storePath?: string | null; apiKey?: string; usePythonMl?: boolean }) {
    this.storePath = options?.storePath === undefined
      ? path.resolve(process.cwd(), 'data', 'contracts_store.json')
      : options.storePath;
    this.usePythonMl = options?.usePythonMl ?? true;
    this.retrievalEngine = new GraphRAGRetrievalEngine(this.graphStore, this.vectorIndex);
    this.synthesizer = new GraphRAGSynthesizer(options?.apiKey);
    this.initializeCorpus();
  }

  private initializeCorpus(): void {
    // Load persisted contracts if present, otherwise seed CUAD corpus
    if (this.storePath && fs.existsSync(this.storePath)) {
      try {
        const raw = fs.readFileSync(this.storePath, 'utf-8');
        const parsed = JSON.parse(raw) as PersistedStore;
        if (Array.isArray(parsed.contracts) && parsed.contracts.length > 0) {
          const clausesByContract = new Map<string, Clause[]>();
          for (const cl of parsed.clauses) {
            if (!clausesByContract.has(cl.contractId)) {
              clausesByContract.set(cl.contractId, []);
            }
            clausesByContract.get(cl.contractId)!.push(cl);
          }
          for (const contract of parsed.contracts) {
            const list = clausesByContract.get(contract.id) ?? [];
            this.graphStore.upsertContract(contract, list);
          }
          this.vectorIndex.buildIndex(parsed.clauses);
          return;
        }
      } catch {
        // Fallback to clean seed if store file is malformed
      }
    }

    for (const seed of CUAD_SEED_CONTRACTS) {
      this.ingestContractText({
        id: seed.id,
        title: seed.title,
        filename: seed.filename,
        split: seed.split,
        pageCount: seed.pageCount,
        rawText: seed.rawText,
        skipSave: true,
      });
    }
    this.saveToDisk();
  }

  private saveToDisk(): void {
    if (!this.storePath) return;
    try {
      const dir = path.dirname(this.storePath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      const payload: PersistedStore = {
        contracts: this.graphStore.listContracts(),
        clauses: this.graphStore.fetchContractClauses(),
      };
      fs.writeFileSync(this.storePath, JSON.stringify(payload, null, 2), 'utf-8');
    } catch {
      // Non-fatal persistence error in ephemeral environments
    }
  }

  public async ingestPdfUpload(
    buffer: Buffer,
    originalFilename: string
  ): Promise<{ contract: Contract; clauses: Clause[] }> {
    const { text, pageCount } = await extractTextFromPdfBuffer(buffer);
    const baseName = originalFilename.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '_');
    const uniqueId = `${baseName}_${Date.now().toString(36)}`;
    return this.ingestContractTextAsync({
      id: uniqueId,
      title: originalFilename.replace(/\.pdf$/i, ''),
      filename: originalFilename,
      split: 'uploaded',
      pageCount,
      rawText: text,
    });
  }

  public async ingestContractTextAsync(params: {
    id?: string;
    title: string;
    filename: string;
    split?: Contract['split'];
    pageCount?: number;
    rawText: string;
    skipSave?: boolean;
  }): Promise<{ contract: Contract; clauses: Clause[] }> {
    const cleanedText = params.rawText.trim();
    if (cleanedText.length < 40) {
      throw new Error('Contract text is too short (minimum 40 characters required).');
    }

    if (!this.usePythonMl) {
      return this.ingestContractText(params);
    }

    const contractId =
      params.id ??
      `${params.title.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 40)}_${Date.now().toString(36)}`;

    await this.pythonBridge.ensureSynced(this.graphStore.fetchContractClauses());
    const pyRes = await this.pythonBridge.ingestText({
      contractId,
      title: params.title,
      rawText: cleanedText,
      filename: params.filename,
      pageCount: params.pageCount ?? 1,
      split: params.split ?? 'uploaded',
    });

    const contract: Contract = {
      ...pyRes.contract,
      uploadedAt: new Date().toISOString(),
    };
    const processedClauses: Clause[] = pyRes.clauses;

    this.graphStore.upsertContract(contract, processedClauses);
    for (const clause of processedClauses) {
      this.vectorIndex.addClause(clause);
    }
    if (!params.skipSave) {
      this.saveToDisk();
    }
    return { contract, clauses: processedClauses };
  }

  public ingestContractText(params: {
    id?: string;
    title: string;
    filename: string;
    split?: Contract['split'];
    pageCount?: number;
    rawText: string;
    skipSave?: boolean;
  }): { contract: Contract; clauses: Clause[] } {
    const cleanedText = params.rawText.trim();
    if (cleanedText.length < 40) {
      throw new Error('Contract text is too short (minimum 40 characters required).');
    }

    const contractId =
      params.id ??
      `${params.title.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 40)}_${Date.now().toString(36)}`;

    const segments = segmentContractClauses(cleanedText);
    const validSegments = segments.filter((s) => !s.isStub);
    if (validSegments.length === 0) {
      throw new Error('No substantive contractual clauses (>= 40 chars) could be segmented.');
    }

    let high = 0;
    let medium = 0;
    let low = 0;

    const processedClauses: Clause[] = validSegments.map((seg, idx) => {
      const clauseNum = idx + 1;
      const entities = extractLegalEntities(seg.text);
      const risk = this.riskClassifier.predictRisk(seg.text);

      if (risk.riskLevel === RiskLevel.HIGH) high += 1;
      else if (risk.riskLevel === RiskLevel.MEDIUM) medium += 1;
      else low += 1;

      return {
        id: `${contractId}_${clauseNum}`,
        contractId,
        contractTitle: params.title,
        index: clauseNum,
        heading: seg.heading,
        text: seg.text,
        wordCount: seg.wordCount,
        clauseType: risk.clauseType,
        riskLevel: risk.riskLevel,
        riskScore: risk.riskScore,
        probabilities: risk.probabilities,
        entities,
        isStub: false,
      };
    });

    const contract: Contract = {
      id: contractId,
      title: params.title,
      filename: params.filename,
      split: params.split ?? 'uploaded',
      uploadedAt: new Date().toISOString(),
      pageCount: params.pageCount ?? 1,
      clauseCount: processedClauses.length,
      riskSummary: { high, medium, low },
    };

    this.graphStore.upsertContract(contract, processedClauses);
    for (const clause of processedClauses) {
      this.vectorIndex.addClause(clause);
    }

    if (!params.skipSave) {
      this.saveToDisk();
    }

    return { contract, clauses: processedClauses };
  }

  public deleteContract(contractId: string): boolean {
    const existing = this.graphStore.getContract(contractId);
    if (!existing) return false;
    this.graphStore.removeContract(contractId);
    this.vectorIndex.removeContract(contractId);
    this.saveToDisk();
    return true;
  }

  public async deleteContractAsync(contractId: string): Promise<boolean> {
    const removed = this.deleteContract(contractId);
    if (removed && this.usePythonMl) {
      await this.pythonBridge.syncClauses(this.graphStore.fetchContractClauses());
    }
    return removed;
  }

  public async queryGraph(
    question: string,
    contractId?: string | null,
    topK = 5
  ): Promise<QueryResponse> {
    let retrieval;
    if (this.usePythonMl) {
      await this.pythonBridge.ensureSynced(this.graphStore.fetchContractClauses());
      retrieval = await this.pythonBridge.retrieveContext(
        question,
        topK,
        contractId || null
      );
    } else {
      retrieval = this.retrievalEngine.retrieveContext(
        question,
        topK,
        contractId || null
      );
    }

    const synthesis = await this.synthesizer.synthesize(question, retrieval.clauses);

    return {
      question,
      contractId: contractId || null,
      answer: synthesis.answer,
      refused: synthesis.refused,
      citations: retrieval.clauses,
      graphPaths: retrieval.graphPaths,
      metrics: {
        ...retrieval.metrics,
        synthesisLatencyMs: synthesis.synthesisLatencyMs,
      },
    };
  }

  public getBenchmarkReport(): BenchmarkReport {
    return {
      ...CUAD_BENCHMARK_BASE,
      liveCorpusStats: this.graphStore.getStats(),
    };
  }
}
