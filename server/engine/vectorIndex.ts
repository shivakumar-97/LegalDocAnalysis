import type { Clause } from '../../src/types/graphrag.ts';

const EMBEDDING_DIM = 384;

const LEGAL_SYNONYMS: Record<string, string[]> = {
  obligations: ['obligation', 'duty', 'duties', 'shall', 'must', 'covenant', 'responsible'],
  terminate: ['termination', 'terminating', 'cancel', 'cancellation', 'expire', 'expiration', 'notice'],
  assign: ['assignment', 'transfer', 'delegate', 'delegation', 'mortgage', 'subcontract', 'sublicense', 'assignee'],
  liability: ['liable', 'indemnify', 'indemnification', 'damages', 'cap', 'uncapped', 'losses'],
  confidential: ['confidentiality', 'non-disclosure', 'nda', 'secret', 'proprietary'],
  compete: ['non-compete', 'competition', 'competing', 'exclusivity', 'exclusive', 'solicit'],
  payment: ['consideration', 'fee', 'fees', 'royalty', 'revenue', 'allocation', 'price', 'usd'],
  govern: ['governing', 'law', 'jurisdiction', 'venue', 'dispute', 'arbitration'],
  audit: ['inspect', 'records', 'books', 'compliance'],
  warranty: ['warranties', 'representation', 'disclaim', 'merchantability'],
};

function fnv1aHash(str: string, seed = 2166136261): number {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

const STOPWORDS = new Set([
  'is', 'of', 'in', 'to', 'on', 'at', 'by', 'or', 'as', 'an', 'be', 'it', 'we', 'us',
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were',
  'will', 'shall', 'any', 'all', 'into', 'such', 'other', 'under', 'have', 'has',
  'had', 'not', 'but', 'what', 'which', 'who', 'whom', 'how', 'when', 'where',
  'why', 'can', 'could', 'would', 'should', 'may', 'might', 'about', 'there',
  'their', 'they', 'them', 'its', 'than', 'then', 'only', 'also', 'more', 'most',
]);

export function tokenizeForEmbedding(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !STOPWORDS.has(t));
}

/**
 * Generates a deterministic 384-dimensional L2-normalized semantic vector
 * analogous to Sentence-BERT (all-MiniLM-L6-v2) 384-d clause representations.
 */
export function generate384Embedding(text: string): Float32Array {
  const vec = new Float32Array(EMBEDDING_DIM);
  const tokens = tokenizeForEmbedding(text);

  if (tokens.length === 0) {
    return vec;
  }

  const addFeature = (feature: string, weight: number) => {
    const idx1 = fnv1aHash(feature, 2166136261) % EMBEDDING_DIM;
    const idx2 = fnv1aHash(feature, 2166136267) % EMBEDDING_DIM;
    const sign1 = (fnv1aHash(feature, 1315423911) & 1) === 0 ? 1 : -1;
    const sign2 = (fnv1aHash(feature, 2654435761) & 1) === 0 ? 1 : -1;
    vec[idx1] += sign1 * weight;
    vec[idx2] += sign2 * weight * 0.7;
  };

  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    addFeature(`w:${tok}`, 1.0);

    // Stem / prefix subword signal
    if (tok.length >= 5) {
      addFeature(`p:${tok.slice(0, 5)}`, 0.65);
    }

    // Character 3-grams for morphological robustness
    for (let c = 0; c <= tok.length - 3; c++) {
      addFeature(`c3:${tok.slice(c, c + 3)}`, 0.22);
    }

    // Bigram context
    if (i < tokens.length - 1) {
      addFeature(`bi:${tok}_${tokens[i + 1]}`, 0.85);
    }

    // Legal synonym concept expansion
    for (const [concept, synonyms] of Object.entries(LEGAL_SYNONYMS)) {
      if (tok === concept || synonyms.includes(tok)) {
        addFeature(`syn:${concept}`, 1.25);
      }
    }
  }

  // L2 normalization for inner-product (cosine) similarity
  let normSq = 0;
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    normSq += vec[i] * vec[i];
  }
  const norm = Math.sqrt(normSq);
  if (norm > 0) {
    for (let i = 0; i < EMBEDDING_DIM; i++) {
      vec[i] /= norm;
    }
  }

  return vec;
}

export function cosineInnerProduct(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
  }
  return dot;
}

export interface VectorSearchHit {
  clauseId: string;
  similarity: number;
}

/**
 * Mirrors FAISSVectorIndex (IndexFlatIP over 384-d normalized Sentence-BERT vectors).
 */
export class FAISSVectorIndex {
  private embeddings = new Map<string, { contractId: string; vector: Float32Array }>();

  public buildIndex(clauses: Clause[]): void {
    this.embeddings.clear();
    for (const clause of clauses) {
      this.addClause(clause);
    }
  }

  public addClause(clause: Clause): void {
    const richText = `${clause.heading} ${clause.clauseType} ${clause.text}`;
    const vector = generate384Embedding(richText);
    this.embeddings.set(clause.id, {
      contractId: clause.contractId,
      vector,
    });
  }

  public removeContract(contractId: string): void {
    for (const [clauseId, entry] of this.embeddings.entries()) {
      if (entry.contractId === contractId) {
        this.embeddings.delete(clauseId);
      }
    }
  }

  public search(
    queryText: string,
    topK = 1000,
    contractIdFilter?: string | null
  ): VectorSearchHit[] {
    const queryVec = generate384Embedding(queryText);
    const hits: VectorSearchHit[] = [];

    for (const [clauseId, entry] of this.embeddings.entries()) {
      if (contractIdFilter && entry.contractId !== contractIdFilter) {
        continue;
      }
      const sim = cosineInnerProduct(queryVec, entry.vector);
      hits.push({ clauseId, similarity: Math.max(0, sim) });
    }

    hits.sort((a, b) => b.similarity - a.similarity);
    return hits.slice(0, topK);
  }

  public size(): number {
    return this.embeddings.size;
  }
}
