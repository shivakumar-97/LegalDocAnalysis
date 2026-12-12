import { useCallback, useEffect, useState } from 'react';
import { BenchmarksView } from './components/BenchmarksView.tsx';
import { KnowledgeGraphView } from './components/KnowledgeGraphView.tsx';
import { QueryAgentView } from './components/QueryAgentView.tsx';
import { RiskDashboardView } from './components/RiskDashboardView.tsx';
import { Sidebar } from './components/Sidebar.tsx';
import type {
  BenchmarkReport,
  Clause,
  Contract,
  GraphEdge,
  GraphNode,
  GraphStats,
  QueryResponse,
} from './types/graphrag.ts';

type ActiveTab = 'query' | 'risk' | 'graph' | 'benchmarks';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('query');
  const [contracts, setContracts] = useState<Contract[]>([]);
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);

  const [clauses, setClauses] = useState<Clause[]>([]);
  const [clauseSummary, setClauseSummary] = useState({
    high: 0,
    medium: 0,
    low: 0,
    total: 0,
  });
  const [isLoadingClauses, setIsLoadingClauses] = useState(false);

  const [graphNodes, setGraphNodes] = useState<GraphNode[]>([]);
  const [graphEdges, setGraphEdges] = useState<GraphEdge[]>([]);
  const [graphStats, setGraphStats] = useState<GraphStats | null>(null);
  const [isLoadingGraph, setIsLoadingGraph] = useState(false);

  const [benchmarkReport, setBenchmarkReport] = useState<BenchmarkReport | null>(null);
  const [isLoadingBenchmarks, setIsLoadingBenchmarks] = useState(false);

  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const fetchContracts = useCallback(async () => {
    const res = await fetch('/api/contracts');
    if (!res.ok) throw new Error('Failed to load contracts');
    const data = (await res.json()) as { contracts: Contract[] };
    setContracts(data.contracts);
  }, []);

  const fetchClauses = useCallback(async (contractId: string | null) => {
    setIsLoadingClauses(true);
    try {
      const qs = contractId ? `?contractId=${encodeURIComponent(contractId)}` : '';
      const res = await fetch(`/api/clauses${qs}`);
      if (!res.ok) throw new Error('Failed to load clauses');
      const data = (await res.json()) as {
        clauses: Clause[];
        summary: { high: number; medium: number; low: number; total: number };
      };
      setClauses(data.clauses);
      setClauseSummary(data.summary);
    } finally {
      setIsLoadingClauses(false);
    }
  }, []);

  const fetchGraph = useCallback(async (contractId: string | null) => {
    setIsLoadingGraph(true);
    try {
      const qs = contractId ? `?contractId=${encodeURIComponent(contractId)}` : '';
      const res = await fetch(`/api/graph${qs}`);
      if (!res.ok) throw new Error('Failed to load entity map');
      const data = (await res.json()) as {
        nodes: GraphNode[];
        edges: GraphEdge[];
        stats: GraphStats;
      };
      setGraphNodes(data.nodes);
      setGraphEdges(data.edges);
      setGraphStats(data.stats);
    } finally {
      setIsLoadingGraph(false);
    }
  }, []);

  const fetchBenchmarks = useCallback(async () => {
    setIsLoadingBenchmarks(true);
    try {
      const res = await fetch('/api/benchmarks');
      if (!res.ok) throw new Error('Failed to load benchmarks');
      const data = (await res.json()) as BenchmarkReport;
      setBenchmarkReport(data);
    } finally {
      setIsLoadingBenchmarks(false);
    }
  }, []);

  useEffect(() => {
    fetchContracts().catch(console.error);
    fetchBenchmarks().catch(console.error);
  }, [fetchContracts, fetchBenchmarks]);

  useEffect(() => {
    fetchClauses(selectedContractId).catch(console.error);
    fetchGraph(selectedContractId).catch(console.error);
  }, [selectedContractId, fetchClauses, fetchGraph]);

  const handleUploadPdf = async (file: File) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await fetch('/api/contracts/upload', {
        method: 'POST',
        body: formData,
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to upload contract.');
      }
      await Promise.all([fetchContracts(), fetchBenchmarks()]);
      setSelectedContractId(data.contract.id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleUploadText = async (title: string, text: string) => {
    setIsUploading(true);
    setUploadError(null);
    try {
      const res = await fetch('/api/contracts/upload', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, text }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to analyze contract text.');
      }
      await Promise.all([fetchContracts(), fetchBenchmarks()]);
      setSelectedContractId(data.contract.id);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Ingestion failed.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDeleteContract = async (id: string) => {
    try {
      const res = await fetch(`/api/contracts/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to remove contract.');
      }
      if (selectedContractId === id) {
        setSelectedContractId(null);
      }
      await Promise.all([fetchContracts(), fetchBenchmarks()]);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to remove contract.');
    }
  };

  const runGraphQuery = async (
    question: string,
    overrideContractId?: string | null
  ): Promise<QueryResponse> => {
    const scopeId =
      overrideContractId !== undefined ? overrideContractId : selectedContractId;
    const res = await fetch('/api/query', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        question,
        contract_id: scopeId,
        top_k: 5,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || 'Query request failed.');
    }
    return data as QueryResponse;
  };

  const selectedContract = contracts.find((c) => c.id === selectedContractId);
  const selectedContractTitle = selectedContract
    ? selectedContract.title
    : 'all indexed agreements';

  return (
    <div className="min-h-screen bg-[#F3F4F6] text-[#141923] flex flex-col lg:flex-row">
      <Sidebar
        contracts={contracts}
        selectedContractId={selectedContractId}
        onSelectContract={setSelectedContractId}
        onUploadPdf={handleUploadPdf}
        onUploadText={handleUploadText}
        onDeleteContract={handleDeleteContract}
        isUploading={isUploading}
        uploadError={uploadError}
        onClearUploadError={() => setUploadError(null)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean workspace navigation */}
        <header className="bg-[#F3F4F6]/90 backdrop-blur-sm border-b border-slate-200/80 px-6 sm:px-10 py-3.5 flex items-center justify-between gap-8 sticky top-0 z-20">
          <nav
            aria-label="Workspace views"
            className="flex items-center gap-6 overflow-x-auto"
          >
            {(
              [
                { id: 'query', label: 'Ask contracts' },
                { id: 'risk', label: 'Clause risks' },
                { id: 'graph', label: 'Entity map' },
                { id: 'benchmarks', label: 'Accuracy' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`py-1.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === tab.id
                    ? 'border-[#2346D9] text-slate-950'
                    : 'border-transparent text-slate-500 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <div className="hidden md:block text-xs text-slate-500 truncate max-w-[320px] shrink-0">
            Scope: <span className="font-medium text-slate-900">{selectedContractTitle}</span>
          </div>
        </header>

        {/* Main Workspace Content */}
        <main className="flex-1 px-6 sm:px-10 py-8 max-w-6xl w-full">
          {activeTab === 'query' && (
            <QueryAgentView
              selectedContractId={selectedContractId}
              selectedContractTitle={selectedContractTitle}
              onRunQuery={(q) => runGraphQuery(q)}
            />
          )}

          {activeTab === 'risk' && (
            <RiskDashboardView
              selectedContractTitle={selectedContractTitle}
              clauses={clauses}
              summary={clauseSummary}
              isLoading={isLoadingClauses}
            />
          )}

          {activeTab === 'graph' && (
            <KnowledgeGraphView
              selectedContractTitle={selectedContractTitle}
              nodes={graphNodes}
              edges={graphEdges}
              stats={graphStats}
              isLoading={isLoadingGraph}
            />
          )}

          {activeTab === 'benchmarks' && (
            <BenchmarksView
              report={benchmarkReport}
              isLoading={isLoadingBenchmarks}
              onRunVerificationQuery={runGraphQuery}
            />
          )}
        </main>
      </div>
    </div>
  );
}
