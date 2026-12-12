import React, { useEffect, useMemo, useState } from 'react';
import { Network } from 'lucide-react';
import {
  RiskLevel,
  type GraphEdge,
  type GraphNode,
  type GraphStats,
} from '../types/graphrag.ts';

interface KnowledgeGraphViewProps {
  selectedContractTitle: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  stats: GraphStats | null;
  isLoading: boolean;
}

interface PositionedNode extends GraphNode {
  x: number;
  y: number;
}

export const KnowledgeGraphView: React.FC<KnowledgeGraphViewProps> = ({
  selectedContractTitle,
  nodes,
  edges,
  stats,
  isLoading,
}) => {
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  useEffect(() => {
    if (selectedNodeId && !nodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [nodes, selectedNodeId]);

  const positioned = useMemo(() => {
    const width = 920;
    const height = 520;

    const contracts = nodes.filter((n) => n.nodeType === 'Contract');
    const clauses = nodes.filter((n) => n.nodeType === 'Clause');
    const entities = nodes
      .filter((n) => n.nodeType === 'Entity')
      .sort((a, b) => (b.inDegree ?? 1) - (a.inDegree ?? 1))
      .slice(0, 22);

    const visibleIds = new Set<string>([
      ...contracts.map((c) => c.id),
      ...clauses.map((c) => c.id),
      ...entities.map((e) => e.id),
    ]);

    const map = new Map<string, PositionedNode>();

    const placeRow = (items: GraphNode[], yBase: number, waveAmp: number) => {
      const count = items.length;
      if (count === 0) return;
      const padX = 56;
      const usableW = width - padX * 2;
      items.forEach((item, idx) => {
        const x = count === 1 ? width / 2 : padX + (usableW * idx) / (count - 1);
        const y = yBase + (idx % 2 === 0 ? -waveAmp : waveAmp);
        map.set(item.id, { ...item, x, y });
      });
    };

    placeRow(contracts, 64, 0);
    if (clauses.length > 14) {
      const mid = Math.ceil(clauses.length / 2);
      placeRow(clauses.slice(0, mid), 195, 18);
      placeRow(clauses.slice(mid), 295, 18);
    } else {
      placeRow(clauses, 235, 24);
    }
    placeRow(entities, 435, 22);

    const visibleEdges = edges.filter(
      (e) => visibleIds.has(e.source) && visibleIds.has(e.target)
    );

    return {
      width,
      height,
      nodes: Array.from(map.values()),
      nodeMap: map,
      edges: visibleEdges,
    };
  }, [nodes, edges]);

  const activeNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return positioned.nodeMap.get(selectedNodeId) ?? null;
  }, [selectedNodeId, positioned.nodeMap]);

  const connectedEdges = useMemo(() => {
    if (!activeNode) return [];
    return positioned.edges.filter(
      (e) => e.source === activeNode.id || e.target === activeNode.id
    );
  }, [activeNode, positioned.edges]);

  const connectedNeighbors = useMemo(() => {
    if (!activeNode) return [];
    return connectedEdges
      .map((e) => {
        const otherId = e.source === activeNode.id ? e.target : e.source;
        return {
          edgeType: e.type,
          node: positioned.nodeMap.get(otherId),
        };
      })
      .filter((x): x is { edgeType: GraphEdge['type']; node: PositionedNode } => Boolean(x.node));
  }, [activeNode, connectedEdges, positioned.nodeMap]);

  const getClauseFill = (risk?: RiskLevel) => {
    if (risk === RiskLevel.HIGH) return '#B91C1C';
    if (risk === RiskLevel.MEDIUM) return '#B45309';
    return '#047857';
  };

  if (isLoading || !stats) {
    return (
      <div className="h-[520px] bg-white rounded-2xl animate-pulse" />
    );
  }

  const maxHubMentions = stats.entityHubs[0]?.mentions || 1;

  return (
    <div className="space-y-7 max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-legal text-2xl sm:text-3xl font-medium tracking-tight text-slate-900">
            Entity and clause map
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Inspect how provisions connect through shared organizations, roles, and jurisdictions in <span className="font-medium text-slate-900">{selectedContractTitle}</span>.
          </p>
        </div>
      </div>

      {/* Unified graph metrics strip */}
      <dl className="bg-white border border-slate-200/80 rounded-2xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200/80">
        <div className="p-5">
          <dt className="text-xs text-slate-500">Graph nodes</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {stats.totalNodes}
          </dd>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.contractNodes} contracts, {stats.clauseNodes} clauses, {stats.entityNodes} entities
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Relationships</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {stats.totalEdges}
          </dd>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {stats.hasClauseEdges} clause links, {stats.mentionsEdges} entity mentions
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Clauses per agreement</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {stats.avgClausesPerContract.toFixed(1)}
          </dd>
          <div className="text-xs text-slate-500 mt-1">
            Substantive segments at least 40 chars
          </div>
        </div>

        <div className="p-5">
          <dt className="text-xs text-slate-500">Entities per clause</dt>
          <dd className="font-legal text-3xl font-medium text-slate-900 tabular-nums mt-1">
            {stats.avgEntitiesPerClause.toFixed(1)}
          </dd>
          <div className="text-xs text-slate-500 mt-1">
            Average 1-hop traversal density
          </div>
        </div>
      </dl>

      {/* Interactive SVG Map + Side Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-white border border-slate-200/80 rounded-2xl p-5 flex flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <Network className="w-4 h-4 text-[#2346D9]" />
              <h2 className="text-sm font-semibold text-slate-900">
                Network view
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#2346D9] inline-block" />
                Agreement
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B91C1C] inline-block" />
                High risk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#B45309] inline-block" />
                Medium risk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#047857] inline-block" />
                Low risk
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-[#334155] inline-block" />
                Entity
              </span>
            </div>
          </div>

          <div className="mt-4 overflow-x-auto">
            <svg
              viewBox={`0 0 ${positioned.width} ${positioned.height}`}
              className="w-full h-auto min-w-[660px] bg-slate-50/70 rounded-xl border border-slate-100"
            >
              <text x={18} y={24} className="fill-slate-400 text-[11px] font-medium">
                Agreements
              </text>
              <text x={18} y={165} className="fill-slate-400 text-[11px] font-medium">
                Clauses
              </text>
              <text x={18} y={395} className="fill-slate-400 text-[11px] font-medium">
                Shared entities
              </text>

              {positioned.edges.map((edge, i) => {
                const src = positioned.nodeMap.get(edge.source);
                const tgt = positioned.nodeMap.get(edge.target);
                if (!src || !tgt) return null;
                const isHighlighted =
                  activeNode &&
                  (edge.source === activeNode.id || edge.target === activeNode.id);

                return (
                  <line
                    key={i}
                    x1={src.x}
                    y1={src.y}
                    x2={tgt.x}
                    y2={tgt.y}
                    stroke={
                      isHighlighted
                        ? '#2346D9'
                        : edge.type === 'HAS_CLAUSE'
                        ? '#CBD5E1'
                        : '#E2E8F0'
                    }
                    strokeWidth={isHighlighted ? 2 : 1}
                    strokeOpacity={activeNode && !isHighlighted ? 0.25 : 0.85}
                  />
                );
              })}

              {positioned.nodes.map((node) => {
                const isSelected = activeNode?.id === node.id;
                const isNeighbor = connectedNeighbors.some(
                  (n) => n.node.id === node.id
                );
                const dimmed = Boolean(activeNode && !isSelected && !isNeighbor);

                if (node.nodeType === 'Contract') {
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="cursor-pointer"
                      opacity={dimmed ? 0.3 : 1}
                    >
                      <rect
                        x={-11}
                        y={-11}
                        width={22}
                        height={22}
                        rx={5}
                        fill="#2346D9"
                        stroke={isSelected ? '#121826' : '#ffffff'}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                      <text
                        y={25}
                        textAnchor="middle"
                        className="fill-slate-700 text-[10px] font-medium"
                      >
                        {node.label.slice(0, 18)}
                      </text>
                    </g>
                  );
                }

                if (node.nodeType === 'Clause') {
                  return (
                    <g
                      key={node.id}
                      transform={`translate(${node.x}, ${node.y})`}
                      onClick={() => setSelectedNodeId(node.id)}
                      className="cursor-pointer"
                      opacity={dimmed ? 0.25 : 1}
                    >
                      <circle
                        r={isSelected ? 10 : 7.5}
                        fill={getClauseFill(node.riskLevel)}
                        stroke={isSelected ? '#121826' : '#ffffff'}
                        strokeWidth={isSelected ? 2.5 : 1.5}
                      />
                    </g>
                  );
                }

                const radius = Math.min(13, 6 + (node.inDegree ?? 1) * 0.9);
                return (
                  <g
                    key={node.id}
                    transform={`translate(${node.x}, ${node.y})`}
                    onClick={() => setSelectedNodeId(node.id)}
                    className="cursor-pointer"
                    opacity={dimmed ? 0.25 : 1}
                  >
                    <circle
                      r={radius}
                      fill="#334155"
                      stroke={isSelected ? '#2346D9' : '#ffffff'}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <text
                      y={radius + 13}
                      textAnchor="middle"
                      className="fill-slate-700 text-[10px] font-medium"
                    >
                      {node.label.slice(0, 16)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
        </div>

        {/* Right 4 cols: Inspector & Entity hubs */}
        <div className="xl:col-span-4 space-y-5">
          <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-2">
              Selected item
            </h3>
            {activeNode ? (
              <div className="space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2 text-slate-500">
                  <span>{activeNode.nodeType}</span>
                  {activeNode.riskLevel && (
                    <span className="font-medium text-slate-800">
                      {activeNode.riskLevel.charAt(0) + activeNode.riskLevel.slice(1).toLowerCase()} risk
                    </span>
                  )}
                </div>
                <div className="font-legal text-base font-medium text-slate-900">
                  {activeNode.label}
                </div>
                {activeNode.clauseType && (
                  <div className="text-slate-600">
                    Category: <span className="font-medium text-slate-900">{activeNode.clauseType}</span>
                  </div>
                )}
                {activeNode.text && (
                  <p className="font-legal text-sm text-slate-700 leading-relaxed bg-slate-50 rounded-xl p-3 max-h-40 overflow-y-auto">
                    {activeNode.text}
                  </p>
                )}
                <div className="pt-2.5 border-t border-slate-100">
                  <div className="font-medium text-slate-800 mb-2">
                    Connected nodes ({connectedNeighbors.length})
                  </div>
                  <div className="space-y-1.5 max-h-40 overflow-y-auto">
                    {connectedNeighbors.slice(0, 10).map((nb, idx) => (
                      <button
                        key={idx}
                        type="button"
                        onClick={() => setSelectedNodeId(nb.node.id)}
                        className="w-full text-left px-3 py-1.5 rounded-lg bg-slate-50 hover:bg-blue-50 text-slate-700 flex items-center justify-between gap-2 transition-colors"
                      >
                        <span className="truncate">{nb.node.label}</span>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {nb.edgeType === 'HAS_CLAUSE' ? 'Clause' : 'Mentions'}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 leading-relaxed">
                Select any node on the map to inspect its clause text and linked entities.
              </p>
            )}
          </div>

          <div className="bg-white border border-slate-200/80 rounded-2xl p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-3.5">
              Most referenced entities
            </h3>
            <div className="space-y-3">
              {stats.entityHubs.slice(0, 8).map((hub) => {
                const pct = Math.round((hub.mentions / maxHubMentions) * 100);
                return (
                  <div key={hub.name} className="space-y-1">
                    <div className="flex items-center justify-between text-xs gap-2">
                      <span className="font-medium text-slate-800 truncate">
                        {hub.name}
                      </span>
                      <span className="tabular-nums text-slate-500 shrink-0">
                        {hub.mentions}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                      <div
                        className="h-full bg-[#2346D9] rounded-full"
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
