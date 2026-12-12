import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import type { CitedClause } from '../../src/types/graphrag.ts';

export const REFUSAL_MESSAGE = 'I cannot answer this based on the provided context.';

export interface SynthesisResult {
  answer: string;
  refused: boolean;
  synthesisLatencyMs: number;
}

const SYSTEM_INSTRUCTION = `You are a legal contract intelligence engine performing strictly grounded, citation-backed synthesis.
Rules you MUST follow without exception:
1. Answer ONLY using the numbered contractual clauses provided in the Context below.
2. Cite supporting clauses inline using bracketed numbers matching the context, e.g. [1], [2], immediately after the statement they support.
3. Never invent, extrapolate, or cite outside legal knowledge, external statutes, or general world facts not explicitly stated in the provided clauses.
4. Highlight material obligations, restrictions, notice periods, and risk tiers (HIGH RISK, MEDIUM RISK, LOW RISK) when relevant to the user's question.
5. If the provided clauses do not contain enough information to answer the question, respond ONLY with the exact sentence: "${REFUSAL_MESSAGE}"
6. Keep your answer crisp, structured, and authoritative (2–5 sentences or concise bullet points with inline [N] citations).`;

export class GraphRAGSynthesizer {
  private readonly ai: GoogleGenAI | null;
  private readonly llmProvider: string;
  private readonly ollamaBaseUrl: string;
  private readonly ollamaModel: string;
  public readonly modelName = 'gemini-4-hydrogen';

  constructor(apiKey?: string) {
    const resolvedKey = apiKey ?? process.env.GEMINI_API_KEY;
    this.llmProvider = (process.env.LLM_PROVIDER ?? 'auto').toLowerCase();
    this.ollamaBaseUrl = (process.env.OLLAMA_BASE_URL ?? '').replace(/\/+$/, '');
    this.ollamaModel = process.env.OLLAMA_MODEL ?? 'llama3.1';

    if (resolvedKey && resolvedKey !== 'MY_GEMINI_API_KEY') {
      this.ai = new GoogleGenAI({
        apiKey: resolvedKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    } else {
      this.ai = null;
    }
  }

  public buildContext(clauses: CitedClause[]): string {
    return clauses
      .map((c) => {
        const entityNames = c.entities.map((e) => e.name).slice(0, 6).join(', ');
        return `[${c.citationNumber}] Contract: ${c.contractId} | Section: ${c.heading} | Category: ${c.clauseType} | Risk: ${c.riskLevel} RISK | Entities: ${entityNames || 'None'}
Text: ${c.text}`;
      })
      .join('\n\n');
  }

  public async synthesize(
    question: string,
    clauses: CitedClause[]
  ): Promise<SynthesisResult> {
    const startNs = performance.now();

    // Guardrail: If retrieval returned 0 grounded clauses, refuse immediately
    if (!clauses || clauses.length === 0) {
      return {
        answer: REFUSAL_MESSAGE,
        refused: true,
        synthesisLatencyMs: Number((performance.now() - startNs).toFixed(2)),
      };
    }

    const contextText = this.buildContext(clauses);
    const userPrompt = `User Question: ${question}

Retrieved Contractual Context:
${contextText}

Provide a strictly grounded answer citing the numbered clauses [1]..[${clauses.length}] inline.`;

    const useOllama =
      this.llmProvider === 'ollama' ||
      (this.llmProvider === 'auto' && !this.ai && Boolean(this.ollamaBaseUrl));

    if (useOllama && this.ollamaBaseUrl) {
      try {
        const resp = await fetch(`${this.ollamaBaseUrl}/api/chat`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: this.ollamaModel,
            stream: false,
            messages: [
              { role: 'system', content: SYSTEM_INSTRUCTION },
              { role: 'user', content: userPrompt },
            ],
            options: { temperature: 0.1 },
          }),
        });
        if (!resp.ok) {
          const errBody = await resp.text();
          throw new Error(`Ollama Llama 3.1 request failed (${resp.status}): ${errBody}`);
        }
        const data = (await resp.json()) as { message?: { content?: string } };
        const rawAnswer = (data.message?.content ?? '').trim();
        if (!rawAnswer) {
          throw new Error('Model returned an empty synthesis response.');
        }
        const refused = rawAnswer
          .toLowerCase()
          .includes('cannot answer this based on the provided context');
        return {
          answer: rawAnswer,
          refused,
          synthesisLatencyMs: Number((performance.now() - startNs).toFixed(2)),
        };
      } catch (ollamaErr) {
        // If running in cloud/preview without a local Ollama daemon, fall back to Gemini when configured
        if (!this.ai) {
          const reason = ollamaErr instanceof Error ? ollamaErr.message : 'connection refused';
          throw new Error(
            `Ollama (${this.ollamaBaseUrl}) is unreachable (${reason}) and GEMINI_API_KEY is not configured.`
          );
        }
      }
    }

    if (!this.ai) {
      throw new Error(
        'GEMINI_API_KEY is not configured. Please add your Gemini API key in Settings > Secrets.'
      );
    }

    const response = await this.ai.models.generateContent({
      model: this.modelName,
      contents: userPrompt,
      config: {
        systemInstruction: SYSTEM_INSTRUCTION,
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
      },
    });

    const rawAnswer = (response.text ?? '').trim();
    if (!rawAnswer) {
      throw new Error('Model returned an empty synthesis response.');
    }

    const refused = rawAnswer
      .toLowerCase()
      .includes('cannot answer this based on the provided context');

    return {
      answer: rawAnswer,
      refused,
      synthesisLatencyMs: Number((performance.now() - startNs).toFixed(2)),
    };
  }
}
