export const RiskLevel = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
} as const;

export type RiskLevel = (typeof RiskLevel)[keyof typeof RiskLevel];

export type CuadRiskTier = 'Low' | 'Medium' | 'High';

export interface ExtractedEntity {
  id: string;
  name: string;
  type: 'ORG' | 'ROLE' | 'DATE' | 'MONEY' | 'JURISDICTION' | 'TERM';
}

export interface Clause {
  id: string;
  contractId: string;
  contractTitle: string;
  index: number;
  heading: string;
  text: string;
  wordCount: number;
  clauseType: string;
  riskLevel: RiskLevel;
  riskScore: number; // 0..1 confidence/severity
  probabilities: {
    low: number;
    medium: number;
    high: number;
  };
  entities: ExtractedEntity[];
  isStub: boolean;
}

export interface Contract {
  id: string;
  title: string;
  filename: string;
  split: 'train' | 'val' | 'test' | 'uploaded';
  uploadedAt: string;
  pageCount: number;
  clauseCount: number;
  riskSummary: {
    high: number;
    medium: number;
    low: number;
  };
}

export interface GraphNode {
  id: string;
  label: string;
  nodeType: 'Contract' | 'Clause' | 'Entity';
  riskLevel?: RiskLevel;
  entityType?: ExtractedEntity['type'];
  clauseType?: string;
  contractId?: string;
  inDegree?: number;
  text?: string;
}

export interface GraphEdge {
  source: string;
  target: string;
  type: 'HAS_CLAUSE' | 'MENTIONS';
}

export interface GraphStats {
  totalNodes: number;
  totalEdges: number;
  contractNodes: number;
  clauseNodes: number;
  entityNodes: number;
  mentionsEdges: number;
  hasClauseEdges: number;
  avgClausesPerContract: number;
  avgEntitiesPerClause: number;
  entityHubs: Array<{
    name: string;
    type: ExtractedEntity['type'];
    mentions: number;
  }>;
}

export interface CitedClause {
  citationNumber: number;
  clauseId: string;
  contractId: string;
  contractTitle: string;
  heading: string;
  text: string;
  clauseType: string;
  riskLevel: RiskLevel;
  riskScore: number;
  baseSimilarity: number;
  riskMultiplier: number;
  riskAdjustedScore: number;
  retrievalSource: 'vector' | 'graph_1hop' | 'contract_fallback';
  sharedEntities: string[];
  entities: ExtractedEntity[];
}

export interface QueryRequest {
  question: string;
  contractId?: string | null;
  topK?: number;
}

export interface QueryResponse {
  question: string;
  contractId: string | null;
  answer: string;
  refused: boolean;
  citations: CitedClause[];
  graphPaths: Array<{
    fromClauseId: string;
    viaEntity: string;
    toClauseId: string;
  }>;
  metrics: {
    retrievalLatencyMs: number;
    synthesisLatencyMs: number;
    candidateCount: number;
    graphExpandedCount: number;
  };
}

export interface BenchmarkReport {
  dataset: {
    name: string;
    totalContracts: number;
    totalAnnotations: number;
    labeledPositiveClauses: number;
    negativeQueries: number;
    totalCategories: number;
    categoryBreakdown: {
      high: number;
      medium: number;
      low: number;
    };
    splitCounts: {
      trainContracts: number;
      trainClauses: number;
      valContracts: number;
      valClauses: number;
      testContracts: number;
      testClauses: number;
    };
    wordCountStats: {
      median: number;
      mean: number;
      max: number;
      skewness: number;
      kurtosis: number;
    };
  };
  bilstmPerformance: {
    testSetSize: number;
    overallAccuracy: number;
    macroF1: number;
    weightedF1: number;
    perClass: Array<{
      riskClass: 'Low' | 'Medium' | 'High';
      precision: number;
      recall: number;
      f1Score: number;
      support: number;
    }>;
    confusionMatrix: number[][]; // 3x3: Low, Medium, High
    modelComparison: Array<{
      approach: string;
      year: number;
      dataset: string;
      precision: number;
      recall: number;
      f1Score: number;
      accuracy: number;
    }>;
  };
  riskMultipliers: {
    HIGH: number;
    MEDIUM: number;
    LOW: number;
  };
  liveCorpusStats: GraphStats;
}
