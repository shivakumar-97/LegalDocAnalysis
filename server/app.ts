import express, {
  type Express,
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import multer from 'multer';
import { RiskLevel } from '../src/types/graphrag.ts';
import { ContractIntelligenceEngine } from './engine/pipeline.ts';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: 15 * 1024 * 1024, // 15 MB PDF cap
  },
});

export function createExpressApp(
  customEngine?: ContractIntelligenceEngine
): { app: Express; engine: ContractIntelligenceEngine } {
  const engine = customEngine ?? new ContractIntelligenceEngine();
  const app = express();

  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', async (_req: Request, res: Response) => {
    const stats = engine.graphStore.getStats();
    let mlRuntime = 'typescript-fallback';
    let modelsActive: Record<string, string> = {};
    try {
      const ping = await engine.pythonBridge.ping();
      mlRuntime = ping.runtime;
      modelsActive = ping.modelsActive;
    } catch {
      mlRuntime = 'unavailable';
    }
    res.json({
      status: 'ok',
      mlRuntime,
      modelsActive,
      contracts: stats.contractNodes,
      clauses: stats.clauseNodes,
      entities: stats.entityNodes,
    });
  });

  // List all contracts
  app.get('/api/contracts', (_req: Request, res: Response) => {
    const contracts = engine.graphStore.listContracts();
    res.json({ contracts });
  });

  // Upload contract PDF (multipart/form-data) or raw text (JSON)
  app.post('/api/contracts/upload', upload.single('file'), async (req: Request, res: Response) => {
    try {
      if (req.file) {
        const filename = req.file.originalname || 'uploaded_contract.pdf';
        const isPdf =
          filename.toLowerCase().endsWith('.pdf') ||
          req.file.mimetype === 'application/pdf';

        if (isPdf) {
          const result = await engine.ingestPdfUpload(req.file.buffer, filename);
          res.status(201).json(result);
          return;
        }

        // Also support .txt/.md legal contract uploads
        if (
          filename.toLowerCase().endsWith('.txt') ||
          filename.toLowerCase().endsWith('.md') ||
          req.file.mimetype.startsWith('text/')
        ) {
          const rawText = req.file.buffer.toString('utf-8');
          const result = await engine.ingestContractTextAsync({
            title: filename.replace(/\.(txt|md)$/i, ''),
            filename,
            rawText,
          });
          res.status(201).json(result);
          return;
        }

        res.status(400).json({
          error: 'Unsupported file format. Please upload a PDF (.pdf) or plain text (.txt) contract.',
        });
        return;
      }

      const { title, text, filename } = req.body as {
        title?: string;
        text?: string;
        filename?: string;
      };

      if (!text || typeof text !== 'string') {
        res.status(400).json({
          error: 'Provide a PDF file upload or a JSON body with { title, text }.',
        });
        return;
      }

      const safeTitle = (title || 'Untitled Commercial Contract').trim();
      const result = await engine.ingestContractTextAsync({
        title: safeTitle,
        filename: filename || `${safeTitle.replace(/\s+/g, '_')}.txt`,
        rawText: text,
      });
      res.status(201).json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to process contract.';
      res.status(400).json({ error: message });
    }
  });

  // Delete a contract
  app.delete('/api/contracts/:id', async (req: Request, res: Response) => {
    const idParam = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const removed = await engine.deleteContractAsync(decodeURIComponent(idParam));
    if (!removed) {
      res.status(404).json({ error: 'Contract not found.' });
      return;
    }
    res.json({ deleted: true, id: idParam });
  });

  // Fetch clauses (optionally scoped by contractId and/or riskLevel)
  app.get('/api/clauses', (req: Request, res: Response) => {
    const contractId =
      typeof req.query.contractId === 'string' && req.query.contractId.trim()
        ? req.query.contractId.trim()
        : null;
    const riskParam =
      typeof req.query.riskLevel === 'string' ? req.query.riskLevel.toUpperCase() : null;

    let clauses = engine.graphStore.fetchContractClauses(contractId);
    const summary = {
      high: clauses.filter((c) => c.riskLevel === RiskLevel.HIGH).length,
      medium: clauses.filter((c) => c.riskLevel === RiskLevel.MEDIUM).length,
      low: clauses.filter((c) => c.riskLevel === RiskLevel.LOW).length,
      total: clauses.length,
    };

    if (
      riskParam === RiskLevel.HIGH ||
      riskParam === RiskLevel.MEDIUM ||
      riskParam === RiskLevel.LOW
    ) {
      clauses = clauses.filter((c) => c.riskLevel === riskParam);
    }

    res.json({ clauses, summary });
  });

  // GraphRAG Query & Grounded Synthesis
  app.post('/api/query', async (req: Request, res: Response) => {
    try {
      const { question, contract_id, contractId, top_k, topK } = req.body as {
        question?: string;
        contract_id?: string | null;
        contractId?: string | null;
        top_k?: number;
        topK?: number;
      };

      if (!question || typeof question !== 'string' || !question.trim()) {
        res.status(400).json({ error: 'Query question is required.' });
        return;
      }

      const scopedContractId = contractId ?? contract_id ?? null;
      const k = Math.min(Math.max(Number(topK ?? top_k ?? 5) || 5, 1), 10);

      const response = await engine.queryGraph(question.trim(), scopedContractId, k);
      res.json(response);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'An unexpected error occurred during GraphRAG query.';
      const status =
        message.includes('GEMINI_API_KEY') || message.includes('API_KEY_INVALID') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  // Knowledge Graph snapshot & stats
  app.get('/api/graph', (req: Request, res: Response) => {
    const contractId =
      typeof req.query.contractId === 'string' && req.query.contractId.trim()
        ? req.query.contractId.trim()
        : null;
    const maxClauses = Math.min(Math.max(Number(req.query.maxClauses) || 48, 5), 120);

    const snapshot = engine.graphStore.getGraphSnapshot(contractId, maxClauses);
    const stats = engine.graphStore.getStats(contractId);

    res.json({
      ...snapshot,
      stats,
    });
  });

  // Evaluation & CUAD Benchmark Report
  app.get('/api/benchmarks', (_req: Request, res: Response) => {
    res.json(engine.getBenchmarkReport());
  });

  // JSON error handler for Multer file size / malformed JSON errors
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      const status = err.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
      const msg =
        err.code === 'LIMIT_FILE_SIZE'
          ? 'Uploaded file exceeds the 15 MB maximum limit.'
          : err.message;
      res.status(status).json({ error: msg });
      return;
    }
    if (err instanceof SyntaxError && 'body' in err) {
      res.status(400).json({ error: 'Malformed JSON request payload.' });
      return;
    }
    const message = err instanceof Error ? err.message : 'Internal server error.';
    res.status(500).json({ error: message });
  });

  return { app, engine };
}
