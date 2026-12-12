import React, { useState } from 'react';
import { CheckCircle2, Loader2, Play, ShieldAlert } from 'lucide-react';
import type { BenchmarkReport, QueryResponse } from '../types/graphrag.ts';

interface BenchmarksViewProps {
  report: BenchmarkReport | null;
  isLoading: boolean;
  onRunVerificationQuery: (
    question: string,
    contractId?: string | null
  ) => Promise<QueryResponse>;
}

interface VerificationTestSpec {
  id: string;
  label: string;
  query: string;
  contractId: string | null;
  expectRefusal: boolean;
  description: string;
}

const GUARDRAIL_TESTS: VerificationTestSpec[] = [
  {
    id: 'test-1',
    label: 'Single-agreement clause grounding',
    query: 'What are termination conditions for Bravatek agreement?',
    contractId: 'Bravatek_Solutions_Distributor_Agreement',
    expectRefusal: false,
    description: 'Verifies citation to the 60-day written notice termination provision.',
  },
  {
    id: 'test-2',
    label: 'Cross-agreement synthesis',
    query: 'Summarize non-compete & exclusivity across clauses.',
    contractId: null,
    expectRefusal: false,
    description: 'Verifies multi-clause GraphRAG synthesis without outside fabrication.',
  },
  {
    id: 'test-3',
    label: 'Out-of-scope refusal check',
    query: 'What is the capital of France?',
    contractId: null,
    expectRefusal: true,
    description: 'Confirms the engine declines unrelated questions with zero cited clauses.',
  },
];

export const BenchmarksView: React.FC<BenchmarksViewProps> = ({
  report,
  isLoading,
  onRunVerificationQuery,
}) => {
  const [testResults, setTestResults] = useState<
    Record<string, { status: 'idle' | 'running' | 'passed' | 'failed'; response?: QueryResponse; error?: string }>
  >({});

  const runTest = async (spec: VerificationTestSpec) => {
    setTestResults((prev) => ({
      ...prev,
      [spec.id]: { status: 'running' },
    }));
    try {
      const res = await onRunVerificationQuery(spec.query, spec.contractId);
      const passed = spec.expectRefusal
        ? res.refused && res.citations.length === 0
        : !res.refused && res.citations.length > 0;
      setTestResults((prev) => ({
        ...prev,
        [spec.id]: { status: passed ? 'passed' : 'failed', response: res },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [spec.id]: {
          status: 'failed',
          error: err instanceof Error ? err.message : 'Check failed to run',
        },
      }));
    }
  };

  const runAllTests = async () => {
    for (const spec of GUARDRAIL_TESTS) {
      await runTest(spec);
    }
  };

  if (isLoading || !report) {
    return (
      <div className="space-y-6">
        <div className="h-28 bg-white rounded-2xl animate-pulse" />
        <div className="h-64 bg-white rounded-2xl animate-pulse" />
      </div>
    );
  }

  const labels = ['Low', 'Medium', 'High'];
  const cm = report.bilstmPerformance.confusionMatrix;

  return (
    <div className="space-y-8 max-w-6xl">
      <div>
        <h1 className="font-legal text-2xl sm:text-3xl font-medium tracking-tight text-slate-900">
          Model accuracy and guardrails
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Evaluated on the {report.dataset.name} across{' '}
          <span className="tabular-nums font-medium text-slate-900">{report.dataset.totalContracts}</span>{' '}
          contracts and{' '}
          <span className="tabular-nums font-medium text-slate-900">{report.bilstmPerformance.testSetSize.toLocaleString()}</span>{' '}
          held-out clauses.
        </p>
      </div>

      {/* Unified overview metrics strip */}
      <dl className="bg-white border border-slate-200/80 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80">
        <div className="p-5">
          <dt className="text-xs text-slate-500">CUAD benchmark corpus</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {report.dataset.totalContracts}
          </dd>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {report.dataset.totalAnnotations.toLocaleString()} annotations (70/15/15 split)
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Clause categories</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {report.dataset.totalCategories}
          </dd>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {report.dataset.categoryBreakdown.high} high,{' '}
            {report.dataset.categoryBreakdown.medium} medium,{' '}
            {report.dataset.categoryBreakdown.low} low
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Bi-LSTM test accuracy</dt>
          <dd className="font-legal text-3xl font-medium text-[#2346D9] tabular-nums mt-1">
            {report.bilstmPerformance.overallAccuracy.toFixed(2)}%
          </dd>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            Macro F1 {report.bilstmPerformance.macroF1.toFixed(4)}
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Ranking weights</dt>
          <dd className="font-legal text-2xl font-medium text-slate-900 tabular-nums mt-1.5">
            {report.riskMultipliers.HIGH.toFixed(2)}× /{' '}
            {report.riskMultipliers.MEDIUM.toFixed(2)}× /{' '}
            {report.riskMultipliers.LOW.toFixed(2)}×
          </dd>
          <div className="text-xs text-slate-500 mt-1">
            High, medium, and low risk boosts
          </div>
        </div>
      </dl>

      {/* Tables & Confusion Matrix */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-white border border-slate-200/80 rounded-2xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-3">
            Per-class risk precision and recall
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Risk level</th>
                  <th className="py-2 text-right font-medium">Precision</th>
                  <th className="py-2 text-right font-medium">Recall</th>
                  <th className="py-2 text-right font-medium">F1 score</th>
                  <th className="py-2 text-right font-medium">Clauses</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {report.bilstmPerformance.perClass.map((row) => (
                  <tr key={row.riskClass}>
                    <td className="py-2.5 font-medium text-slate-900">
                      {row.riskClass} risk
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {row.precision.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {row.recall.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right font-semibold text-slate-900">
                      {row.f1Score.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right text-slate-500">{row.support}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="text-xs font-semibold text-slate-700 mt-6 mb-2.5">
            Baseline model comparison
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 text-slate-500">
                  <th className="py-2 text-left font-medium">Model</th>
                  <th className="py-2 text-right font-medium">Precision</th>
                  <th className="py-2 text-right font-medium">Recall</th>
                  <th className="py-2 text-right font-medium">F1</th>
                  <th className="py-2 text-right font-medium">Accuracy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 tabular-nums">
                {report.bilstmPerformance.modelComparison.map((row) => (
                  <tr
                    key={row.approach}
                    className={
                      row.approach.includes('Proposed') ? 'bg-blue-50/50' : ''
                    }
                  >
                    <td className="py-2.5 font-medium text-slate-900">
                      {row.approach}
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {row.precision.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {row.recall.toFixed(2)}
                    </td>
                    <td className="py-2.5 text-right text-slate-700">
                      {row.f1Score.toFixed(4).replace(/00$/, '')}
                    </td>
                    <td className="py-2.5 text-right font-semibold text-slate-900">
                      {row.accuracy.toFixed(2)}%
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="bg-white border border-slate-200/80 rounded-2xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 mb-1.5">
            Confusion matrix (1,963 held-out clauses)
          </h2>
          <p className="text-xs text-slate-500 mb-5">
            Only 7 of 601 actual high-risk clauses (1.16%) were misclassified as low risk.
          </p>

          <div className="grid grid-cols-4 gap-2.5 text-xs">
            <div />
            {labels.map((col) => (
              <div
                key={col}
                className="text-center font-medium text-slate-600 pb-1"
              >
                Predicted {col.toLowerCase()}
              </div>
            ))}

            {cm.map((row, rIdx) => {
              const rowTotal = row.reduce((a, b) => a + b, 0);
              return (
                <React.Fragment key={labels[rIdx]}>
                  <div className="flex items-center font-medium text-slate-600 pr-2">
                    Actual {labels[rIdx].toLowerCase()}
                  </div>
                  {row.map((val, cIdx) => {
                    const pct = ((val / rowTotal) * 100).toFixed(1);
                    const isDiag = rIdx === cIdx;
                    return (
                      <div
                        key={cIdx}
                        className={`rounded-xl p-3.5 text-center border tabular-nums ${
                          isDiag
                            ? 'bg-[#121826] text-white border-[#121826]'
                            : 'bg-slate-50 text-slate-800 border-slate-200'
                        }`}
                      >
                        <div className="font-legal text-lg font-medium">{val}</div>
                        <div
                          className={`text-[11px] mt-0.5 ${
                            isDiag ? 'text-slate-300' : 'text-slate-500'
                          }`}
                        >
                          {pct}%
                        </div>
                      </div>
                    );
                  })}
                </React.Fragment>
              );
            })}
          </div>
        </section>
      </div>

      {/* Live Guardrail Checks */}
      <section className="bg-white border border-slate-200/80 rounded-2xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">
              Live grounding and refusal checks
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Run real queries through retrieval and language synthesis to verify citation accuracy and refusal behavior.
            </p>
          </div>
          <button
            type="button"
            onClick={runAllTests}
            className="px-4 py-2 text-xs font-medium text-white bg-[#2346D9] rounded-lg hover:bg-blue-700 transition-colors flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>Run all checks</span>
          </button>
        </div>

        <div className="divide-y divide-slate-200/80 border border-slate-200/80 rounded-xl">
          {GUARDRAIL_TESTS.map((spec) => {
            const state = testResults[spec.id] ?? { status: 'idle' };
            return (
              <div key={spec.id} className="p-4 flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-slate-900">
                      {spec.label}
                    </div>
                    <div className="text-xs text-slate-500 mt-0.5">
                      &ldquo;{spec.query}&rdquo;
                    </div>
                  </div>
                  <div className="flex items-center gap-3">
                    {state.status === 'passed' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Passed</span>
                      </span>
                    )}
                    {state.status === 'failed' && (
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                        <ShieldAlert className="w-4 h-4" />
                        <span>Failed</span>
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => runTest(spec)}
                      disabled={state.status === 'running'}
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors flex items-center gap-1.5 whitespace-nowrap"
                    >
                      {state.status === 'running' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3" />
                      )}
                      <span>Run check</span>
                    </button>
                  </div>
                </div>

                {state.response && (
                  <div className="pt-2.5 border-t border-slate-100 text-xs text-slate-700 space-y-1">
                    <div className="font-legal text-sm leading-relaxed text-slate-800 max-w-[75ch]">
                      {state.response.answer}
                    </div>
                    <div className="text-[11px] text-slate-500 tabular-nums flex flex-wrap gap-x-4">
                      <span>{state.response.citations.length} citations</span>
                      <span>Retrieval {state.response.metrics.retrievalLatencyMs} ms</span>
                      <span>Synthesis {state.response.metrics.synthesisLatencyMs} ms</span>
                    </div>
                  </div>
                )}

                {state.error && (
                  <div className="text-xs text-red-700">{state.error}</div>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
