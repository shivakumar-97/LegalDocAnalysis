import { RiskLevel, type CitedClause, type Clause } from '../../src/types/graphrag.ts';
import { KnowledgeGraphStore } from './knowledgeGraph.ts';
import { FAISSVectorIndex, tokenizeForEmbedding } from './vectorIndex.ts';

export const RISK_MULTIPLIERS: Record<RiskLevel, number> = {
  [RiskLevel.HIGH]: 1.2,
  [RiskLevel.MEDIUM]: 1.05,
  [RiskLevel.LOW]: 0.9,
};

export interface RetrievalOutput {
  clauses: CitedClause[];
  graphPaths: Array<{
    fromClauseId: string;
    viaEntity: string;
    toClauseId: string;
  }>;
  metrics: {
    retrievalLatencyMs: number;
    candidateCount: number;
    graphExpandedCount: number;
  };
}

/**
 * GraphRAGRetrievalEngine (modeled after Fig 3.3 and Fig 3.4):
 *   1. Dense vector search via FAISSVectorIndex
 *   2. 1-hop graph expansion via KnowledgeGraphStore
 *   3. Stub filtering (>= 40 chars)
 *   4. Risk-aware re-ranking (High: 1.20x, Medium: 1.05x, Low: 0.90x)
 *   5. Out-of-domain relevance threshold gating
 */
export class GraphRAGRetrievalEngine {
  private readonly graphStore: KnowledgeGraphStore;
  private readonly vectorIndex: FAISSVectorIndex;

  constructor(graphStore: KnowledgeGraphStore, vectorIndex: FAISSVectorIndex) {
    this.graphStore = graphStore;
    this.vectorIndex = vectorIndex;
  }

  public filterStubs(clauses: Clause[], minLen = 40): Clause[] {
    return clauses.filter((c) => !c.isStub && c.text.trim().length >= minLen);
  }

  public retrieveContext(
    query: string,
    topK = 5,
    contractIdFilter?: string | null
  ): RetrievalOutput {
    const startNs = performance.now();
    const cleanedQuery = query.trim();

    if (!cleanedQuery) {
      return {
        clauses: [],
        graphPaths: [],
        metrics: {
          retrievalLatencyMs: 0,
          candidateCount: 0,
          graphExpandedCount: 0,
        },
      };
    }

    // 1. Dense Vector Search (top_k = 1000 candidates as in Fig 3.3 / 3.4)
    const vectorHits = this.vectorIndex.search(cleanedQuery, 1000, contractIdFilter);
    const simByClauseId = new Map<string, number>();
    for (const hit of vectorHits) {
      simByClauseId.set(hit.clauseId, hit.similarity);
    }

    // Check out-of-domain / relevance guardrail:
    // Require meaningful semantic similarity or lexical token overlap with corpus clauses
    const queryTokens = tokenizeForEmbedding(cleanedQuery);
    const topSeeds = vectorHits.slice(0, 6);
    const maxRawSim = topSeeds[0]?.similarity ?? 0;

    // Also compute lexical + morphological stem overlap on top candidates
    const normalizeMorph = (w: string) =>
      w
        .replace(/(?:ations?|ments?|ing|ies|ied|ed|es|s)$/i, '')
        .toLowerCase();

    let bestLexicalOverlap = 0;
    for (const hit of vectorHits.slice(0, 20)) {
      const cl = this.graphStore.getClause(hit.clauseId);
      if (!cl) continue;
      const clTokens = tokenizeForEmbedding(`${cl.heading} ${cl.clauseType} ${cl.text}`);
      const clTokenSet = new Set(clTokens);
      const clMorphs = new Set(clTokens.map(normalizeMorph));
      let matches = 0;
      for (const qt of queryTokens) {
        if (clTokenSet.has(qt) || clMorphs.has(normalizeMorph(qt))) matches += 1;
      }
      const overlap = queryTokens.length > 0 ? matches / queryTokens.length : 0;
      if (overlap > bestLexicalOverlap) {
        bestLexicalOverlap = overlap;
      }
    }

    // Out-of-domain guardrail (e.g., "What is the capital of France?")
    // Reject if semantic similarity is below floor OR there is zero lexical grounding with moderate similarity
    if (maxRawSim < 0.14 || (bestLexicalOverlap === 0 && maxRawSim < 0.35)) {
      const latency = Number((performance.now() - startNs).toFixed(2));
      return {
        clauses: [],
        graphPaths: [],
        metrics: {
          retrievalLatencyMs: latency,
          candidateCount: vectorHits.length,
          graphExpandedCount: 0,
        },
      };
    }

    // Select seed clauses above minimum relevance threshold
    const seedHits = topSeeds.filter((h) => h.similarity >= 0.08);
    const seedClauseIds = seedHits.map((h) => h.clauseId);

    // 2. 1-Hop Graph Expansion via KnowledgeGraphStore
    const expansion = this.graphStore.expand1HopEntities(seedClauseIds, contractIdFilter);

    // 3. Combine seed clauses + 1-hop expanded clauses (+ contract fallback if scoped & sparse)
    const candidateMap = new Map<
      string,
      {
        clause: Clause;
        baseSimilarity: number;
        source: 'vector' | 'graph_1hop' | 'contract_fallback';
        sharedEntities: string[];
      }
    >();

    for (const hit of seedHits) {
      const cl = this.graphStore.getClause(hit.clauseId);
      if (!cl) continue;
      candidateMap.set(cl.id, {
        clause: cl,
        baseSimilarity: hit.similarity,
        source: 'vector',
        sharedEntities: [],
      });
    }

    for (const expId of expansion.expandedClauseIds) {
      const cl = this.graphStore.getClause(expId);
      if (!cl) continue;
      const shared = Array.from(expansion.sharedEntitiesByClause.get(expId) ?? []);
      const baseSim = simByClauseId.get(expId) ?? 0.12;
      if (!candidateMap.has(expId)) {
        // Give 1-hop graph neighbors a relational boost proportional to shared entity hubs
        const relationalBase = Math.max(baseSim, 0.18 + Math.min(shared.length, 3) * 0.04);
        candidateMap.set(expId, {
          clause: cl,
          baseSimilarity: relationalBase,
          source: 'graph_1hop',
          sharedEntities: shared,
        });
      } else {
        candidateMap.get(expId)!.sharedEntities = shared;
      }
    }

    // Contract fallback if scoped to a specific contract and fewer than topK candidates
    if (contractIdFilter && candidateMap.size < topK) {
      const contractClauses = this.graphStore.fetchContractClauses(contractIdFilter);
      for (const cl of contractClauses) {
        if (candidateMap.size >= topK * 2) break;
        if (!candidateMap.has(cl.id)) {
          const baseSim = simByClauseId.get(cl.id) ?? 0.05;
          if (baseSim >= 0.05) {
            candidateMap.set(cl.id, {
              clause: cl,
              baseSimilarity: baseSim,
              source: 'contract_fallback',
              sharedEntities: [],
            });
          }
        }
      }
    }

    // 4. Filter stubs (< 40 chars)
    const validClauses = this.filterStubs(
      Array.from(candidateMap.values()).map((v) => v.clause),
      40
    );
    const validIds = new Set(validClauses.map((c) => c.id));

    // 5. Risk-Aware Re-ranking (High: 1.20x, Medium: 1.05x, Low: 0.90x)
    const ranked: CitedClause[] = [];
    for (const [cid, item] of candidateMap.entries()) {
      if (!validIds.has(cid)) continue;
      const mult = RISK_MULTIPLIERS[item.clause.riskLevel] ?? 1.0;
      const adjusted = Number((item.baseSimilarity * mult).toFixed(4));
      ranked.push({
        citationNumber: 0, // assigned after sorting
        clauseId: item.clause.id,
        contractId: item.clause.contractId,
        contractTitle: item.clause.contractTitle,
        heading: item.clause.heading,
        text: item.clause.text,
        clauseType: item.clause.clauseType,
        riskLevel: item.clause.riskLevel,
        riskScore: item.clause.riskScore,
        baseSimilarity: Number(item.baseSimilarity.toFixed(4)),
        riskMultiplier: mult,
        riskAdjustedScore: adjusted,
        retrievalSource: item.source,
        sharedEntities: item.sharedEntities,
        entities: item.clause.entities,
      });
    }

    ranked.sort((a, b) => b.riskAdjustedScore - a.riskAdjustedScore);
    const topResults = ranked.slice(0, topK).map((item, idx) => ({
      ...item,
      citationNumber: idx + 1,
    }));

    const selectedIdSet = new Set(topResults.map((r) => r.clauseId));
    const relevantPaths = expansion.paths.filter(
      (p) => selectedIdSet.has(p.toClauseId) || selectedIdSet.has(p.fromClauseId)
    );

    const latencyMs = Number((performance.now() - startNs).toFixed(2));

    return {
      clauses: topResults,
      graphPaths: relevantPaths.slice(0, 12),
      metrics: {
        retrievalLatencyMs: latencyMs,
        candidateCount: vectorHits.length,
        graphExpandedCount: expansion.expandedClauseIds.size,
      },
    };
  }
}
