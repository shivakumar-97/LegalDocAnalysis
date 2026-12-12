import React, { useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { RiskLevel, type Clause } from '../types/graphrag.ts';
import { renderRiskIndicator } from './QueryAgentView.tsx';

interface RiskDashboardViewProps {
  selectedContractTitle: string;
  clauses: Clause[];
  summary: {
    high: number;
    medium: number;
    low: number;
    total: number;
  };
  isLoading: boolean;
}

export const RiskDashboardView: React.FC<RiskDashboardViewProps> = ({
  selectedContractTitle,
  clauses,
  summary,
  isLoading,
}) => {
  const [riskFilter, setRiskFilter] = useState<'ALL' | RiskLevel>('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const filteredClauses = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return clauses.filter((cl) => {
      if (riskFilter !== 'ALL' && cl.riskLevel !== riskFilter) {
        return false;
      }
      if (!q) return true;
      return (
        cl.text.toLowerCase().includes(q) ||
        cl.heading.toLowerCase().includes(q) ||
        cl.clauseType.toLowerCase().includes(q) ||
        cl.id.toLowerCase().includes(q)
      );
    });
  }, [clauses, riskFilter, searchQuery]);

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-24 bg-white rounded-2xl animate-pulse" />
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-white rounded-xl animate-pulse" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-7 max-w-5xl">
      <div>
        <h1 className="font-legal text-2xl sm:text-3xl font-medium tracking-tight text-slate-900">
          Clause risk profile
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Showing <span className="tabular-nums font-medium text-slate-900">{summary.total}</span> evaluated clauses in <span className="font-medium text-slate-900">{selectedContractTitle}</span>.
        </p>
      </div>

      {/* Unified risk overview ledger */}
      <div className="bg-white border border-slate-200/80 rounded-2xl grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-slate-200/80 overflow-hidden">
        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === RiskLevel.HIGH ? 'ALL' : RiskLevel.HIGH)}
          className={`text-left p-5 transition-colors ${
            riskFilter === RiskLevel.HIGH ? 'bg-red-50/70' : 'hover:bg-slate-50/70'
          }`}
        >
          <div className="text-xs font-medium text-red-700">High risk exposure</div>
          <div className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1.5">
            {summary.high}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.total > 0
              ? `${((summary.high / summary.total) * 100).toFixed(1)}% of clauses, 1.20× weight`
              : 'No clauses'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === RiskLevel.MEDIUM ? 'ALL' : RiskLevel.MEDIUM)}
          className={`text-left p-5 transition-colors ${
            riskFilter === RiskLevel.MEDIUM ? 'bg-amber-50/70' : 'hover:bg-slate-50/70'
          }`}
        >
          <div className="text-xs font-medium text-amber-800">Medium risk review</div>
          <div className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1.5">
            {summary.medium}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.total > 0
              ? `${((summary.medium / summary.total) * 100).toFixed(1)}% of clauses, 1.05× weight`
              : 'No clauses'}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setRiskFilter(riskFilter === RiskLevel.LOW ? 'ALL' : RiskLevel.LOW)}
          className={`text-left p-5 transition-colors ${
            riskFilter === RiskLevel.LOW ? 'bg-emerald-50/70' : 'hover:bg-slate-50/70'
          }`}
        >
          <div className="text-xs font-medium text-emerald-800">Low risk standard</div>
          <div className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1.5">
            {summary.low}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {summary.total > 0
              ? `${((summary.low / summary.total) * 100).toFixed(1)}% of clauses, 0.90× weight`
              : 'No clauses'}
          </div>
        </button>
      </div>

      {/* Filter & search controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(['ALL', RiskLevel.HIGH, RiskLevel.MEDIUM, RiskLevel.LOW] as const).map(
            (tier) => {
              const label =
                tier === 'ALL'
                  ? `All (${summary.total})`
                  : tier === RiskLevel.HIGH
                  ? `High (${summary.high})`
                  : tier === RiskLevel.MEDIUM
                  ? `Medium (${summary.medium})`
                  : `Low (${summary.low})`;

              return (
                <button
                  key={tier}
                  type="button"
                  onClick={() => setRiskFilter(tier)}
                  className={`px-3.5 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                    riskFilter === tier
                      ? 'bg-[#121826] text-white'
                      : 'bg-white border border-slate-200 text-slate-700 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              );
            }
          )}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search clauses or categories..."
            aria-label="Search clauses"
            className="w-full pl-8 pr-3 py-2 text-xs bg-white border border-slate-300 rounded-lg focus:outline-none focus:border-[#2346D9]"
          />
        </div>
      </div>

      {/* Clause ledger */}
      {filteredClauses.length === 0 ? (
        <div className="bg-white border border-slate-200/80 rounded-2xl p-10 text-center text-sm text-slate-600">
          No clauses match the active filter. Select All or clear the search box to view every provision.
        </div>
      ) : (
        <div className="bg-white border border-slate-200/80 rounded-2xl divide-y divide-slate-200/70">
          {filteredClauses.map((clause) => (
            <article key={clause.id} className="p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-3 mb-2.5">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {clause.heading}
                  </h2>
                  <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5">
                    <span>{clause.clauseType}</span>
                    <span>{clause.contractTitle}</span>
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <span className="text-xs text-slate-500 tabular-nums">
                    {(clause.riskScore * 100).toFixed(1)}% confidence
                  </span>
                  {renderRiskIndicator(clause.riskLevel)}
                </div>
              </div>

              <p className="font-legal text-[15px] text-slate-800 leading-[1.68] max-w-[74ch]">
                {clause.text}
              </p>

              {clause.entities.length > 0 && (
                <div className="mt-3 pt-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="text-slate-400">Entities:</span>
                  {clause.entities.map((ent) => (
                    <span
                      key={ent.id}
                      className="px-2 py-0.5 rounded bg-slate-100 text-slate-700"
                    >
                      {ent.name}
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
