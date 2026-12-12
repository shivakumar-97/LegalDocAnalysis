import type {
  Clause,
  Contract,
  ExtractedEntity,
  GraphEdge,
  GraphNode,
  GraphStats,
} from '../../src/types/graphrag.ts';

export interface GraphExpansionResult {
  expandedClauseIds: Set<string>;
  sharedEntitiesByClause: Map<string, Set<string>>;
  paths: Array<{
    fromClauseId: string;
    viaEntity: string;
    toClauseId: string;
  }>;
}

/**
 * Knowledge Graph Store (modeled after Neo4jGraphStore in Fig 3.3):
 * Stores Contract -> HAS_CLAUSE -> Clause -> MENTIONS -> Entity
 * and performs 1-hop entity traversal for GraphRAG expansion.
 */
export class KnowledgeGraphStore {
  private contracts = new Map<string, Contract>();
  private clauses = new Map<string, Clause>();
  private entities = new Map<string, ExtractedEntity>();

  // Adjacency indices for fast 1-hop traversal
  private contractToClauses = new Map<string, Set<string>>();
  private clauseToEntities = new Map<string, Set<string>>();
  private entityToClauses = new Map<string, Set<string>>();

  public clear(): void {
    this.contracts.clear();
    this.clauses.clear();
    this.entities.clear();
    this.contractToClauses.clear();
    this.clauseToEntities.clear();
    this.entityToClauses.clear();
  }

  public upsertContract(contract: Contract, contractClauses: Clause[]): void {
    this.removeContract(contract.id);
    this.contracts.set(contract.id, contract);
    const clauseIdSet = new Set<string>();

    for (const clause of contractClauses) {
      this.clauses.set(clause.id, clause);
      clauseIdSet.add(clause.id);

      const entSet = new Set<string>();
      for (const ent of clause.entities) {
        this.entities.set(ent.id, ent);
        entSet.add(ent.id);

        if (!this.entityToClauses.has(ent.id)) {
          this.entityToClauses.set(ent.id, new Set<string>());
        }
        this.entityToClauses.get(ent.id)!.add(clause.id);
      }
      this.clauseToEntities.set(clause.id, entSet);
    }

    this.contractToClauses.set(contract.id, clauseIdSet);
  }

  public removeContract(contractId: string): void {
    const existingClauseIds = this.contractToClauses.get(contractId);
    if (existingClauseIds) {
      for (const cid of existingClauseIds) {
        const entIds = this.clauseToEntities.get(cid);
        if (entIds) {
          for (const eid of entIds) {
            const cSet = this.entityToClauses.get(eid);
            if (cSet) {
              cSet.delete(cid);
              if (cSet.size === 0) {
                this.entityToClauses.delete(eid);
                this.entities.delete(eid);
              }
            }
          }
        }
        this.clauseToEntities.delete(cid);
        this.clauses.delete(cid);
      }
      this.contractToClauses.delete(contractId);
    }
    this.contracts.delete(contractId);
  }

  public listContracts(): Contract[] {
    return Array.from(this.contracts.values());
  }

  public getContract(contractId: string): Contract | undefined {
    return this.contracts.get(contractId);
  }

  public getClause(clauseId: string): Clause | undefined {
    return this.clauses.get(clauseId);
  }

  public fetchContractClauses(contractId?: string | null): Clause[] {
    if (!contractId) {
      return Array.from(this.clauses.values());
    }
    const cids = this.contractToClauses.get(contractId);
    if (!cids) return [];
    const list: Clause[] = [];
    for (const cid of cids) {
      const c = this.clauses.get(cid);
      if (c) list.push(c);
    }
    return list.sort((a, b) => a.index - b.index);
  }

  /**
   * 1-hop graph expansion:
   * Given seed clause IDs, traverse Clause -[:MENTIONS]-> Entity <-[:MENTIONS]- RelatedClause
   * returning connected clauses within the optional contract scope.
   */
  public expand1HopEntities(
    seedClauseIds: string[],
    contractIdFilter?: string | null
  ): GraphExpansionResult {
    const expandedClauseIds = new Set<string>();
    const sharedEntitiesByClause = new Map<string, Set<string>>();
    const paths: Array<{ fromClauseId: string; viaEntity: string; toClauseId: string }> = [];
    const seenPaths = new Set<string>();

    for (const seedId of seedClauseIds) {
      const entityIds = this.clauseToEntities.get(seedId);
      if (!entityIds) continue;

      for (const entId of entityIds) {
        const entity = this.entities.get(entId);
        const relatedClauses = this.entityToClauses.get(entId);
        if (!entity || !relatedClauses) continue;

        for (const targetClauseId of relatedClauses) {
          if (targetClauseId === seedId) continue;
          const targetClause = this.clauses.get(targetClauseId);
          if (!targetClause) continue;
          if (contractIdFilter && targetClause.contractId !== contractIdFilter) {
            continue;
          }

          expandedClauseIds.add(targetClauseId);

          if (!sharedEntitiesByClause.has(targetClauseId)) {
            sharedEntitiesByClause.set(targetClauseId, new Set<string>());
          }
          sharedEntitiesByClause.get(targetClauseId)!.add(entity.name);

          const pathKey = `${seedId}|${entity.name}|${targetClauseId}`;
          if (!seenPaths.has(pathKey) && paths.length < 30) {
            seenPaths.add(pathKey);
            paths.push({
              fromClauseId: seedId,
              viaEntity: entity.name,
              toClauseId: targetClauseId,
            });
          }
        }
      }
    }

    return {
      expandedClauseIds,
      sharedEntitiesByClause,
      paths,
    };
  }

  public getStats(contractIdFilter?: string | null): GraphStats {
    const scopedContracts = contractIdFilter
      ? Array.from(this.contracts.values()).filter((c) => c.id === contractIdFilter)
      : Array.from(this.contracts.values());

    const scopedClauses = this.fetchContractClauses(contractIdFilter);
    const entityMentionCounts = new Map<string, { entity: ExtractedEntity; count: number }>();

    let mentionsEdges = 0;
    for (const cl of scopedClauses) {
      mentionsEdges += cl.entities.length;
      for (const ent of cl.entities) {
        const prev = entityMentionCounts.get(ent.id);
        if (prev) {
          prev.count += 1;
        } else {
          entityMentionCounts.set(ent.id, { entity: ent, count: 1 });
        }
      }
    }

    const contractNodes = scopedContracts.length;
    const clauseNodes = scopedClauses.length;
    const entityNodes = entityMentionCounts.size;
    const hasClauseEdges = clauseNodes;

    const entityHubs = Array.from(entityMentionCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map((item) => ({
        name: item.entity.name,
        type: item.entity.type,
        mentions: item.count,
      }));

    return {
      totalNodes: contractNodes + clauseNodes + entityNodes,
      totalEdges: hasClauseEdges + mentionsEdges,
      contractNodes,
      clauseNodes,
      entityNodes,
      mentionsEdges,
      hasClauseEdges,
      avgClausesPerContract:
        contractNodes > 0 ? Number((clauseNodes / contractNodes).toFixed(2)) : 0,
      avgEntitiesPerClause:
        clauseNodes > 0 ? Number((mentionsEdges / clauseNodes).toFixed(2)) : 0,
      entityHubs,
    };
  }

  public getGraphSnapshot(
    contractIdFilter?: string | null,
    maxClauses = 48
  ): { nodes: GraphNode[]; edges: GraphEdge[] } {
    const nodes: GraphNode[] = [];
    const edges: GraphEdge[] = [];
    const addedNodeIds = new Set<string>();

    const scopedContracts = contractIdFilter
      ? Array.from(this.contracts.values()).filter((c) => c.id === contractIdFilter)
      : Array.from(this.contracts.values());

    for (const c of scopedContracts) {
      const nodeId = `contract:${c.id}`;
      addedNodeIds.add(nodeId);
      nodes.push({
        id: nodeId,
        label: c.title,
        nodeType: 'Contract',
        contractId: c.id,
      });
    }

    const scopedClauses = this.fetchContractClauses(contractIdFilter).slice(0, maxClauses);
    const entityDegree = new Map<string, { ent: ExtractedEntity; deg: number }>();

    for (const cl of scopedClauses) {
      for (const ent of cl.entities) {
        const prev = entityDegree.get(ent.id);
        if (prev) prev.deg += 1;
        else entityDegree.set(ent.id, { ent, deg: 1 });
      }
    }

    for (const cl of scopedClauses) {
      const clNodeId = `clause:${cl.id}`;
      addedNodeIds.add(clNodeId);
      nodes.push({
        id: clNodeId,
        label: cl.heading || cl.id,
        nodeType: 'Clause',
        riskLevel: cl.riskLevel,
        clauseType: cl.clauseType,
        contractId: cl.contractId,
        text: cl.text,
      });
      edges.push({
        source: `contract:${cl.contractId}`,
        target: clNodeId,
        type: 'HAS_CLAUSE',
      });

      for (const ent of cl.entities) {
        const entNodeId = `entity:${ent.id}`;
        if (!addedNodeIds.has(entNodeId)) {
          addedNodeIds.add(entNodeId);
          nodes.push({
            id: entNodeId,
            label: ent.name,
            nodeType: 'Entity',
            entityType: ent.type,
            inDegree: entityDegree.get(ent.id)?.deg ?? 1,
          });
        }
        edges.push({
          source: clNodeId,
          target: entNodeId,
          type: 'MENTIONS',
        });
      }
    }

    return { nodes, edges };
  }
}
