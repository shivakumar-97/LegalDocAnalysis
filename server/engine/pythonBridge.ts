import { spawn, type ChildProcessWithoutNullStreams } from 'child_process';
import path from 'path';
import readline from 'readline';
import type { CitedClause, Clause, Contract } from '../../src/types/graphrag.ts';

interface PendingRequest {
  resolve: (value: Record<string, unknown>) => void;
  reject: (err: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TIMEOUT_MS = 30_000;

export class PythonMlBridge {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private rl: readline.Interface | null = null;
  private pending = new Map<string, PendingRequest>();
  private reqCounter = 0;
  private synced = false;
  private syncPromise: Promise<void> | null = null;

  private ensureStarted(): void {
    if (this.proc && !this.proc.killed) {
      return;
    }

    const workerScript = path.resolve(process.cwd(), 'ml-python', 'worker.py');
    this.proc = spawn('python3', [workerScript], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    this.rl = readline.createInterface({
      input: this.proc.stdout,
      crlfDelay: Infinity,
    });

    this.rl.on('line', (line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        const msg = JSON.parse(trimmed) as Record<string, unknown>;
        const id = String(msg.id ?? '');
        const entry = this.pending.get(id);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(id);
        if (msg.ok) {
          entry.resolve(msg);
        } else {
          entry.reject(new Error(String(msg.error ?? 'Python ML worker error')));
        }
      } catch (err) {
        console.error('Failed to parse Python ML worker response:', err);
      }
    });

    this.proc.on('exit', () => {
      this.synced = false;
      this.syncPromise = null;
      for (const [, entry] of this.pending.entries()) {
        clearTimeout(entry.timer);
        entry.reject(new Error('Python ML worker exited unexpectedly.'));
      }
      this.pending.clear();
      this.proc = null;
    });
  }

  private call<T = Record<string, unknown>>(
    payload: Record<string, unknown>,
    timeoutMs = DEFAULT_TIMEOUT_MS
  ): Promise<T> {
    this.ensureStarted();
    const id = `req_${++this.reqCounter}`;
    const body = JSON.stringify({ ...payload, id });

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`Python ML worker request timed out after ${timeoutMs}ms`));
      }, timeoutMs);

      this.pending.set(id, {
        resolve: (val) => resolve(val as T),
        reject,
        timer,
      });

      this.proc!.stdin.write(body + '\n', (err) => {
        if (err) {
          clearTimeout(timer);
          this.pending.delete(id);
          reject(err);
        }
      });
    });
  }

  public async ping(): Promise<{ runtime: string; modelsActive: Record<string, string> }> {
    const res = await this.call<{ runtime: string; modelsActive?: Record<string, string> }>({
      op: 'ping',
    });
    return {
      runtime: res.runtime,
      modelsActive: res.modelsActive ?? {},
    };
  }

  public async ensureSynced(clauses: Clause[]): Promise<void> {
    if (this.synced) return;
    if (!this.syncPromise) {
      this.syncPromise = this.syncClauses(clauses)
        .then(() => {
          this.synced = true;
        })
        .finally(() => {
          this.syncPromise = null;
        });
    }
    return this.syncPromise;
  }

  public async syncClauses(clauses: Clause[]): Promise<number> {
    const res = await this.call<{ indexed: number }>({
      op: 'sync_clauses',
      clauses,
    });
    this.synced = true;
    return res.indexed;
  }

  public async ingestText(params: {
    contractId: string;
    title: string;
    rawText: string;
    filename: string;
    pageCount: number;
    split: Contract['split'];
  }): Promise<{ contract: Contract; clauses: Clause[] }> {
    const res = await this.call<{ contract: Contract; clauses: Clause[] }>({
      op: 'ingest_text',
      ...params,
    });
    return { contract: res.contract, clauses: res.clauses };
  }

  public async retrieveContext(
    query: string,
    topK = 5,
    contractId?: string | null
  ): Promise<{
    clauses: CitedClause[];
    graphPaths: Array<{ fromClauseId: string; viaEntity: string; toClauseId: string }>;
    metrics: { retrievalLatencyMs: number; candidateCount: number; graphExpandedCount: number };
  }> {
    const res = await this.call<{
      clauses: CitedClause[];
      graphPaths: Array<{ fromClauseId: string; viaEntity: string; toClauseId: string }>;
      metrics: { retrievalLatencyMs: number; candidateCount: number; graphExpandedCount: number };
    }>({
      op: 'retrieve',
      query,
      topK,
      contractId: contractId ?? null,
    });
    return {
      clauses: res.clauses,
      graphPaths: res.graphPaths,
      metrics: res.metrics,
    };
  }

  public close(): void {
    for (const [, entry] of this.pending.entries()) {
      clearTimeout(entry.timer);
      entry.reject(new Error('Python ML worker closed.'));
    }
    this.pending.clear();
    this.rl?.close();
    if (this.proc && !this.proc.killed) {
      this.proc.kill();
    }
    this.proc = null;
    this.synced = false;
    this.syncPromise = null;
  }
}
