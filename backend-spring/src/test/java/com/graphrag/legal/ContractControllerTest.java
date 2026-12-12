package com.graphrag.legal;

import com.graphrag.legal.controller.ContractController;
import com.graphrag.legal.model.Models.*;
import com.graphrag.legal.service.ContractRegistryService;
import com.graphrag.legal.service.GeminiSynthesisService;
import com.graphrag.legal.service.PdfExtractionService;
import com.graphrag.legal.service.PythonMlClient;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.WebMvcTest;
import org.springframework.http.MediaType;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.MockMvc;

import java.util.List;
import java.util.Map;

import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(ContractController.class)
class ContractControllerTest {

    @Autowired
    private MockMvc mockMvc;

    @MockitoBean
    private ContractRegistryService registryService;

    @MockitoBean
    private PdfExtractionService pdfExtractionService;

    @MockitoBean
    private PythonMlClient pythonMlClient;

    @MockitoBean
    private GeminiSynthesisService geminiSynthesisService;

    @Test
    void healthReportsJavaBackendAndActivePythonMlModels() throws Exception {
        when(pythonMlClient.health()).thenReturn(Map.of(
                "engine", "python-3.11-graphrag-ml",
                "modelsActive", Map.of(
                        "embeddings", "sentence-transformers/all-MiniLM-L6-v2",
                        "vectorIndex", "faiss.IndexFlatIP",
                        "riskClassifier", "pytorch-bilstm-128x2-relu-dropout0.5"
                )
        ));
        when(registryService.getGraphSnapshot(null, 48)).thenReturn(Map.of(
                "stats", Map.of("contractNodes", 6, "clauseNodes", 42, "entityNodes", 35)
        ));

        mockMvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.status").value("ok"))
                .andExpect(jsonPath("$.backend").value("java-21-spring-boot-3.4"))
                .andExpect(jsonPath("$.mlRuntime").value("python-3.11-graphrag-ml"))
                .andExpect(jsonPath("$.modelsActive.vectorIndex").value("faiss.IndexFlatIP"));
    }

    @Test
    void uploadRejectsInvalidPdfWithBadRequest() throws Exception {
        MockMultipartFile corruptPdf = new MockMultipartFile(
                "file", "broken.pdf", "application/pdf", "NOT_A_PDF".getBytes()
        );
        when(pdfExtractionService.extractText(any()))
                .thenThrow(new IllegalArgumentException("Invalid PDF file (missing %PDF header)."));

        mockMvc.perform(multipart("/api/contracts/upload").file(corruptPdf))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error").value("Invalid PDF file (missing %PDF header)."));
    }

    @Test
    void graphAndBenchmarksMatchFrontendSchema() throws Exception {
        when(registryService.getGraphSnapshot(null, 48)).thenReturn(Map.of(
                "nodes", List.of(Map.of("id", "contract:c1", "label", "Test", "nodeType", "Contract")),
                "edges", List.of(),
                "stats", Map.of(
                        "totalNodes", 1, "totalEdges", 0,
                        "contractNodes", 1, "clauseNodes", 0, "entityNodes", 0,
                        "avgClausesPerContract", 0.0, "avgEntitiesPerClause", 0.0
                )
        ));
        when(registryService.getBenchmarks()).thenReturn(Map.of(
                "bilstmPerformance", Map.of(
                        "overallAccuracy", 86.65,
                        "perClass", List.of(Map.of("riskClass", "High", "f1Score", 0.80)),
                        "modelComparison", List.of(Map.of("approach", "Bi-LSTM + GraphRAG (Proposed)", "accuracy", 86.65))
                )
        ));

        mockMvc.perform(get("/api/graph"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.nodes[0].nodeType").value("Contract"))
                .andExpect(jsonPath("$.stats.totalNodes").value(1));

        mockMvc.perform(get("/api/benchmarks"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.bilstmPerformance.perClass[0].riskClass").value("High"))
                .andExpect(jsonPath("$.bilstmPerformance.modelComparison[0].accuracy").value(86.65));
    }

    @Test
    void queryEnforcesRefusalGuardrailOnOutOfDomainQuestions() throws Exception {
        when(pythonMlClient.retrieveContext(eq("What is the capital of France?"), eq(5), isNull()))
                .thenReturn(new MlRetrievalResponse(
                        List.of(),
                        List.of(),
                        Map.of("retrievalLatencyMs", 1.2, "candidateCount", 0, "graphExpandedCount", 0)
                ));
        when(geminiSynthesisService.synthesize(eq("What is the capital of France?"), anyList()))
                .thenReturn(new GeminiSynthesisService.SynthesisResult(
                        GeminiSynthesisService.REFUSAL_MESSAGE, true, 0.1
                ));

        mockMvc.perform(post("/api/query")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"question\":\"What is the capital of France?\"}"))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.refused").value(true))
                .andExpect(jsonPath("$.answer").value(GeminiSynthesisService.REFUSAL_MESSAGE))
                .andExpect(jsonPath("$.citations").isEmpty());
    }
}
