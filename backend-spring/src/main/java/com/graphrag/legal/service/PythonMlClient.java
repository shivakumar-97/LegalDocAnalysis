package com.graphrag.legal.service;

import com.graphrag.legal.model.Models.ClauseDto;
import com.graphrag.legal.model.Models.IngestResponse;
import com.graphrag.legal.model.Models.MlRetrievalResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.util.List;
import java.util.Map;

@Service
public class PythonMlClient {

    private final RestClient restClient;

    public PythonMlClient(@Value("${ml.service.url:http://localhost:8001}") String mlServiceUrl) {
        this.restClient = RestClient.builder()
                .baseUrl(mlServiceUrl)
                .build();
    }

    public Map<String, Object> health() {
        return restClient.get()
                .uri("/health")
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
    }

    public int syncClauses(List<ClauseDto> clauses) {
        Map<String, Object> res = restClient.post()
                .uri("/ml/sync")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of("clauses", clauses))
                .retrieve()
                .body(new ParameterizedTypeReference<>() {});
        if (res == null || res.get("indexed") == null) {
            return 0;
        }
        return ((Number) res.get("indexed")).intValue();
    }

    public IngestResponse ingestContractText(
            String contractId,
            String title,
            String rawText,
            String filename,
            int pageCount,
            String split
    ) {
        return restClient.post()
                .uri("/ml/ingest")
                .contentType(MediaType.APPLICATION_JSON)
                .body(Map.of(
                        "contractId", contractId,
                        "title", title,
                        "rawText", rawText,
                        "filename", filename,
                        "pageCount", pageCount,
                        "split", split
                ))
                .retrieve()
                .body(IngestResponse.class);
    }

    public MlRetrievalResponse retrieveContext(String query, int topK, String contractId) {
        Map<String, Object> payload = contractId == null || contractId.isBlank()
                ? Map.of("query", query, "topK", topK)
                : Map.of("query", query, "topK", topK, "contractId", contractId);

        return restClient.post()
                .uri("/ml/retrieve")
                .contentType(MediaType.APPLICATION_JSON)
                .body(payload)
                .retrieve()
                .body(MlRetrievalResponse.class);
    }
}
