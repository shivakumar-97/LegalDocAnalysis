import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  GitBranch,
  Loader2,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { RiskLevel, type CitedClause, type QueryResponse } from '../types/graphrag.ts';

interface QueryAgentViewProps {
  selectedContractId: string | null;
  selectedContractTitle: string;
  onRunQuery: (question: string) => Promise<QueryResponse>;
}

const SAMPLE_QUESTIONS = [
  "What are the Distributor's main obligations under this agreement?",
  'What are termination conditions for Bravatek agreement?',
  'Summarize non-compete and exclusivity terms across clauses.',
  'What is the capital of France?',
];

export function renderRiskIndicator(level: RiskLevel) {
  if (level === RiskLevel.HIGH) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 bg-red-50 px-2.5 py-0.5 rounded-md">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        <span>High risk</span>
      </span>
    );
  }
  if (level === RiskLevel.MEDIUM) {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-800 bg-amber-50 px-2.5 py-0.5 rounded-md">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        <span>Medium risk</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 px-2.5 py-0.5 rounded-md">
      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
      <span>Low risk</span>
    </span>
  );
}

export const QueryAgentView: React.FC<QueryAgentViewProps> = ({
  selectedContractTitle,
  onRunQuery,
}) => {
  const [question, setQuestion] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<QueryResponse | null>(null);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [highlightedCitation, setHighlightedCitation] = useState<number | null>(null);
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) {
        clearTimeout(flashTimerRef.current);
      }
    };
  }, []);

  const executeQuery = async (qText: string) => {
    const trimmed = qText.trim();
    if (!trimmed) return;
    setQuestion(trimmed);
    setIsLoading(true);
    setError(null);
    setHighlightedCitation(null);
    try {
      const res = await onRunQuery(trimmed);
      setResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to answer that question right now.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    executeQuery(question);
  };

  const scrollToCitation = (num: number) => {
    const el = document.getElementById(`citation-card-${num}`);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' });
      if (flashTimerRef.current) {
        clearTimeout(flashTimerRef.current);
      }
      setHighlightedCitation(num);
      flashTimerRef.current = setTimeout(() => {
        setHighlightedCitation(null);
        flashTimerRef.current = null;
      }, 1700);
    }
  };

  const toggleExpandClause = (clauseId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(clauseId)) next.delete(clauseId);
      else next.add(clauseId);
      return next;
    });
  };

  const renderCitedProse = (text: string) => {
    const parts = text.split(/(\[\d+\])/g);
    return parts.map((part, idx) => {
      const match = part.match(/^\[(\d+)\]$/);
      if (match) {
        const num = Number(match[1]);
        return (
          <button
            key={idx}
            type="button"
            onClick={() => scrollToCitation(num)}
            title={`Jump to source clause ${num}`}
            className="inline-flex items-center justify-center mx-0.5 px-1.5 py-0.5 text-[11px] font-sans font-semibold bg-[#2346D9] text-white rounded hover:bg-blue-700 transition-colors align-baseline"
          >
            {num}
          </button>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  return (
    <div className="space-y-8">
      {/* Open editorial query composer */}
      <section className="max-w-4xl">
        <div className="mb-4">
          <h1 className="font-legal text-2xl sm:text-3xl font-medium tracking-tight text-slate-900">
            Ask across your agreements
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Reviewing <span className="font-medium text-slate-900">{selectedContractTitle}</span> with grounded clause citations and entity links.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2.5">
          <input
            type="text"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Ask about obligations, liability caps, termination notice, or restrictions..."
            aria-label="Legal question"
            className="flex-1 px-4 py-3 text-sm bg-white border border-slate-300 rounded-xl text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-[#2346D9] transition-colors"
          />
          <button
            type="submit"
            disabled={isLoading || !question.trim()}
            className="px-5 py-3 text-sm font-medium text-white bg-[#2346D9] rounded-xl hover:bg-blue-700 disabled:opacity-50 transition-colors flex items-center justify-center gap-2 whitespace-nowrap shrink-0"
          >
            {isLoading && <Loader2 className="w-4 h-4 animate-spin" />}
            <span>{isLoading ? 'Reviewing clauses...' : 'Ask'}</span>
          </button>
        </form>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-xs text-slate-500">Examples:</span>
          {SAMPLE_QUESTIONS.map((sq) => (
            <button
              key={sq}
              type="button"
              disabled={isLoading}
              onClick={() => executeQuery(sq)}
              className="text-xs px-3 py-1.5 rounded-lg bg-white border border-slate-200 hover:border-slate-300 hover:bg-slate-50 text-slate-700 transition-colors text-left"
            >
              {sq}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div className="max-w-4xl bg-red-50 border border-red-200 rounded-xl p-4 text-sm text-red-900">
          <div className="font-medium mb-0.5">Could not complete query</div>
          <div className="text-red-700">{error}</div>
        </div>
      )}

      {/* Split legal brief + source evidence workspace */}
      {result ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-8 items-start">
          {/* Left 7 cols: Grounded answer sheet + 1-hop links */}
          <div className="xl:col-span-7 space-y-6">
            <article className="bg-white rounded-2xl p-6 sm:p-8 border border-slate-200/80">
              <div className="flex flex-wrap items-baseline justify-between gap-2 pb-4 mb-5 border-b border-slate-100">
                <h2 className="font-legal text-lg font-medium text-slate-900 max-w-[60ch]">
                  {result.question}
                </h2>
                <span className="text-xs text-slate-500 tabular-nums shrink-0">
                  {result.refused
                    ? 'Out of scope'
                    : `${result.citations.length} source ${result.citations.length === 1 ? 'clause' : 'clauses'}`}
                </span>
              </div>

              {result.refused ? (
                <div className="flex items-start gap-3.5 py-2">
                  <ShieldOff className="w-5 h-5 text-slate-500 shrink-0 mt-0.5" />
                  <div className="max-w-[65ch]">
                    <p className="font-legal text-base text-slate-900 leading-relaxed">
                      {result.answer}
                    </p>
                    <p className="text-xs text-slate-500 mt-2">
                      No relevant contract clauses matched your question, so the engine declined to answer outside the agreement text.
                    </p>
                  </div>
                </div>
              ) : (
                <div className="font-legal text-[16.5px] leading-[1.72] text-slate-800 whitespace-pre-line max-w-[68ch]">
                  {renderCitedProse(result.answer)}
                </div>
              )}

              <dl className="mt-6 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <dt className="text-slate-500">Retrieval</dt>
                  <dd className="font-medium text-slate-900 tabular-nums mt-0.5">
                    {result.metrics.retrievalLatencyMs} ms
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Synthesis</dt>
                  <dd className="font-medium text-slate-900 tabular-nums mt-0.5">
                    {result.metrics.synthesisLatencyMs} ms
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Clauses searched</dt>
                  <dd className="font-medium text-slate-900 tabular-nums mt-0.5">
                    {result.metrics.candidateCount}
                  </dd>
                </div>
                <div>
                  <dt className="text-slate-500">Entity connections</dt>
                  <dd className="font-medium text-slate-900 tabular-nums mt-0.5">
                    {result.metrics.graphExpandedCount}
                  </dd>
                </div>
              </dl>
            </article>

            {result.graphPaths.length > 0 && (
              <section className="pt-2">
                <div className="flex items-center gap-2 mb-3">
                  <GitBranch className="w-4 h-4 text-[#2346D9]" />
                  <h3 className="text-sm font-semibold text-slate-900">
                    Connected clauses via shared entities
                  </h3>
                </div>
                <div className="divide-y divide-slate-200 bg-white rounded-xl border border-slate-200/80">
                  {result.graphPaths.slice(0, 6).map((p, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-slate-700"
                    >
                      <span className="truncate max-w-[160px] text-slate-600" title={p.fromClauseId}>
                        {p.fromClauseId.split('_').slice(-2).join(' ')}
                      </span>
                      <div className="flex items-center gap-2 shrink-0">
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                        <span className="font-medium text-[#2346D9]">
                          {p.viaEntity}
                        </span>
                        <ArrowRight className="w-3 h-3 text-slate-400" />
                      </div>
                      <span className="truncate max-w-[160px] text-slate-600 text-right" title={p.toClauseId}>
                        {p.toClauseId.split('_').slice(-2).join(' ')}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>

          {/* Right 5 cols: Source evidence inspector */}
          {result.citations.length > 0 && (
            <aside className="xl:col-span-5 space-y-3">
              <div className="flex items-baseline justify-between px-1">
                <h3 className="text-sm font-semibold text-slate-900">
                  Source clauses ({result.citations.length})
                </h3>
                <span className="text-xs text-slate-500">
                  Select a number in the answer to locate
                </span>
              </div>

              {result.citations.map((cite: CitedClause) => {
                const isExpanded = expandedIds.has(cite.clauseId);
                const isFlashing = highlightedCitation === cite.citationNumber;
                const displayText =
                  isExpanded || cite.text.length <= 240
                    ? cite.text
                    : `${cite.text.slice(0, 240)}...`;

                return (
                  <article
                    key={cite.clauseId}
                    id={`citation-card-${cite.citationNumber}`}
                    className={`bg-white border border-slate-200/80 rounded-xl p-4 transition-colors ${
                      isFlashing ? 'citation-flash' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center justify-center w-5 h-5 text-[11px] font-semibold bg-[#2346D9] text-white rounded">
                            {cite.citationNumber}
                          </span>
                          <span className="text-xs font-semibold text-slate-900">
                            {cite.heading}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 mt-1">
                          {cite.contractTitle}
                        </div>
                      </div>
                      {renderRiskIndicator(cite.riskLevel)}
                    </div>

                    <p className="font-legal text-[14.5px] text-slate-800 leading-[1.65] max-w-[70ch]">
                      {displayText}
                    </p>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums">
                        <span>{cite.clauseType}</span>
                        <span>Score {cite.riskAdjustedScore.toFixed(3)} ({cite.riskMultiplier.toFixed(2)}×)</span>
                        <span>
                          {cite.retrievalSource === 'graph_1hop'
                            ? `Linked via ${cite.sharedEntities.join(', ')}`
                            : 'Semantic match'}
                        </span>
                      </div>

                      {cite.text.length > 240 && (
                        <button
                          type="button"
                          onClick={() => toggleExpandClause(cite.clauseId)}
                          className="text-xs font-medium text-[#2346D9] hover:text-blue-700 flex items-center gap-1 whitespace-nowrap"
                        >
                          {isExpanded ? (
                            <>
                              <span>Show less</span>
                              <ChevronUp className="w-3.5 h-3.5" />
                            </>
                          ) : (
                            <>
                              <span>Read full clause</span>
                              <ChevronDown className="w-3.5 h-3.5" />
                            </>
                          )}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </aside>
          )}
        </div>
      ) : (
        <div className="max-w-4xl border-t border-slate-200 pt-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm text-slate-600">
          <div>
            <div className="font-medium text-slate-900 mb-1">1. Semantic search</div>
            <p className="text-xs leading-relaxed">
              Matches your question against 384-dimensional embeddings of every segmented clause.
            </p>
          </div>
          <div>
            <div className="font-medium text-slate-900 mb-1">2. Entity graph expansion</div>
            <p className="text-xs leading-relaxed">
              Follows shared parties, dates, and jurisdictions to pull linked obligations into context.
            </p>
          </div>
          <div>
            <div className="font-medium text-slate-900 mb-1">3. Risk-weighted citations</div>
            <p className="text-xs leading-relaxed">
              Prioritizes high-exposure terms (1.20×) and cites every claim directly to source text.
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
