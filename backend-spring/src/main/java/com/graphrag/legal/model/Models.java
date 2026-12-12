package com.graphrag.legal.model;

import java.util.List;
import java.util.Map;

public final class Models {

    public enum RiskLevel {
        LOW, MEDIUM, HIGH
    }

    public record ExtractedEntity(String id, String name, String type) {}

    public record Probabilities(double low, double medium, double high) {}

    public record RiskSummary(int high, int medium, int low) {}

    public record ClauseDto(
            String id,
            String contractId,
            String contractTitle,
            int index,
            String heading,
            String text,
            int wordCount,
            String clauseType,
            RiskLevel riskLevel,
            double riskScore,
            Probabilities probabilities,
            List<ExtractedEntity> entities,
            boolean isStub
    ) {}

    public record ContractDto(
            String id,
            String title,
            String filename,
            String split,
            String uploadedAt,
            int pageCount,
            int clauseCount,
            RiskSummary riskSummary
    ) {}

    public record IngestResponse(ContractDto contract, List<ClauseDto> clauses) {}

    public record CitedClauseDto(
            int citationNumber,
            String clauseId,
            String contractId,
            String contractTitle,
            String heading,
            String text,
            String clauseType,
            RiskLevel riskLevel,
            double riskScore,
            double baseSimilarity,
            double riskMultiplier,
            double riskAdjustedScore,
            String retrievalSource,
            List<String> sharedEntities,
            List<ExtractedEntity> entities
    ) {}

    public record GraphPathDto(String fromClauseId, String viaEntity, String toClauseId) {}

    public record QueryMetrics(
            double retrievalLatencyMs,
            double synthesisLatencyMs,
            int candidateCount,
            int graphExpandedCount
    ) {}

    public record QueryRequest(String question, String contractId, String contract_id, Integer topK, Integer top_k) {
        public String resolvedContractId() {
            return contractId != null ? contractId : contract_id;
        }

        public int resolvedTopK() {
            Integer val = topK != null ? topK : top_k;
            if (val == null) return 5;
            return Math.min(Math.max(val, 1), 10);
        }
    }

    public record QueryResponse(
            String question,
            String contractId,
            String answer,
            boolean refused,
            List<CitedClauseDto> citations,
            List<GraphPathDto> graphPaths,
            QueryMetrics metrics
    ) {}

    public record TextUploadRequest(String title, String text, String filename) {}

    public record MlRetrievalResponse(
            List<CitedClauseDto> clauses,
            List<GraphPathDto> graphPaths,
            Map<String, Object> metrics
    ) {}
}
