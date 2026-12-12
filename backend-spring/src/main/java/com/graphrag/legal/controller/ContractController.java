package com.graphrag.legal.controller;

import com.graphrag.legal.model.Models.*;
import com.graphrag.legal.service.ContractRegistryService;
import com.graphrag.legal.service.GeminiSynthesisService;
import com.graphrag.legal.service.PdfExtractionService;
import com.graphrag.legal.service.PythonMlClient;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

@RestController
@RequestMapping("/api")
public class ContractController {

    private final ContractRegistryService registryService;
    private final PdfExtractionService pdfExtractionService;
    private final PythonMlClient pythonMlClient;
    private final GeminiSynthesisService geminiSynthesisService;

    public ContractController(
            ContractRegistryService registryService,
            PdfExtractionService pdfExtractionService,
            PythonMlClient pythonMlClient,
            GeminiSynthesisService geminiSynthesisService
    ) {
        this.registryService = registryService;
        this.pdfExtractionService = pdfExtractionService;
        this.pythonMlClient = pythonMlClient;
        this.geminiSynthesisService = geminiSynthesisService;
    }

    @GetMapping("/health")
    public Map<String, Object> health() {
        String mlRuntime = "unavailable";
        Object modelsActive = Map.of();
        try {
            Map<String, Object> pyHealth = pythonMlClient.health();
            if (pyHealth != null) {
                mlRuntime = String.valueOf(pyHealth.getOrDefault("engine", "python-ml"));
                modelsActive = pyHealth.getOrDefault("modelsActive", Map.of());
            }
        } catch (Exception ignored) {
        }

        @SuppressWarnings("unchecked")
        Map<String, Object> stats = (Map<String, Object>) registryService.getGraphSnapshot(null, 48).get("stats");
        Map<String, Object> res = new LinkedHashMap<>();
        res.put("status", "ok");
        res.put("backend", "java-21-spring-boot-3.4");
        res.put("mlRuntime", mlRuntime);
        res.put("modelsActive", modelsActive);
        res.put("contracts", stats.get("contractNodes"));
        res.put("clauses", stats.get("clauseNodes"));
        res.put("entities", stats.get("entityNodes"));
        return res;
    }

    @GetMapping("/contracts")
    public Map<String, Object> listContracts() {
        return Map.of("contracts", registryService.listContracts());
    }

    @PostMapping(value = "/contracts/upload", consumes = MediaType.MULTIPART_FORM_DATA_VALUE)
    public ResponseEntity<?> uploadContractFile(@RequestPart("file") MultipartFile file) {
        try {
            if (file == null || file.isEmpty()) {
                return ResponseEntity.badRequest().body(Map.of("error", "Uploaded file is empty."));
            }
            String filename = file.getOriginalFilename() != null ? file.getOriginalFilename() : "contract.pdf";
            String lower = filename.toLowerCase();

            if (lower.endsWith(".pdf") || "application/pdf".equalsIgnoreCase(file.getContentType())) {
                PdfExtractionService.ExtractedPdf extracted = pdfExtractionService.extractText(file.getBytes());
                String title = filename.replaceAll("(?i)\\.pdf$", "");
                IngestResponse res = registryService.ingestContract(
                        null, title, extracted.text(), filename, extracted.pageCount(), "uploaded"
                );
                return ResponseEntity.status(HttpStatus.CREATED).body(res);
            }

            if (lower.endsWith(".txt") || lower.endsWith(".md")) {
                String rawText = new String(file.getBytes(), StandardCharsets.UTF_8);
                String title = filename.replaceAll("(?i)\\.(txt|md)$", "");
                IngestResponse res = registryService.ingestContract(null, title, rawText, filename, 1, "uploaded");
                return ResponseEntity.status(HttpStatus.CREATED).body(res);
            }

            return ResponseEntity.badRequest().body(Map.of(
                    "error", "Unsupported file format. Please upload a PDF (.pdf) or plain text (.txt) contract."
            ));
        } catch (IllegalArgumentException ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        } catch (Exception ex) {
            return ResponseEntity.badRequest().body(Map.of("error", "Failed to process contract: " + ex.getMessage()));
        }
    }

    @PostMapping(value = "/contracts/upload", consumes = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<?> uploadContractText(@RequestBody TextUploadRequest body) {
        try {
            if (body == null || body.text() == null || body.text().trim().length() < 40) {
                return ResponseEntity.badRequest().body(Map.of(
                        "error", "Provide a JSON body with { title, text } (minimum 40 characters)."
                ));
            }
            String safeTitle = (body.title() == null || body.title().isBlank())
                    ? "Untitled Commercial Contract"
                    : body.title().trim();
            String filename = (body.filename() == null || body.filename().isBlank())
                    ? safeTitle.replaceAll("\\s+", "_") + ".txt"
                    : body.filename();

            IngestResponse res = registryService.ingestContract(null, safeTitle, body.text().trim(), filename, 1, "uploaded");
            return ResponseEntity.status(HttpStatus.CREATED).body(res);
        } catch (Exception ex) {
            return ResponseEntity.badRequest().body(Map.of("error", ex.getMessage()));
        }
    }

    @DeleteMapping("/contracts/{id}")
    public ResponseEntity<?> deleteContract(@PathVariable("id") String id) {
        String decoded = URLDecoder.decode(id, StandardCharsets.UTF_8);
        boolean removed = registryService.deleteContract(decoded);
        if (!removed) {
            return ResponseEntity.status(HttpStatus.NOT_FOUND).body(Map.of("error", "Contract not found."));
        }
        return ResponseEntity.ok(Map.of("deleted", true, "id", decoded));
    }

    @GetMapping("/clauses")
    public Map<String, Object> getClauses(
            @RequestParam(name = "contractId", required = false) String contractId,
            @RequestParam(name = "riskLevel", required = false) String riskLevel
    ) {
        List<ClauseDto> clauses = registryService.fetchClauses(contractId);
        long high = clauses.stream().filter(c -> c.riskLevel() == RiskLevel.HIGH).count();
        long medium = clauses.stream().filter(c -> c.riskLevel() == RiskLevel.MEDIUM).count();
        long low = clauses.stream().filter(c -> c.riskLevel() == RiskLevel.LOW).count();

        Map<String, Object> summary = Map.of(
                "high", high,
                "medium", medium,
                "low", low,
                "total", clauses.size()
        );

        if (riskLevel != null && !riskLevel.isBlank()) {
            String target = riskLevel.trim().toUpperCase();
            clauses = clauses.stream()
                    .filter(c -> c.riskLevel().name().equals(target))
                    .toList();
        }
        return Map.of("clauses", clauses, "summary", summary);
    }

    @PostMapping("/query")
    public ResponseEntity<?> queryGraph(@RequestBody QueryRequest body) {
        if (body == null || body.question() == null || body.question().isBlank()) {
            return ResponseEntity.badRequest().body(Map.of("error", "Query question is required."));
        }

        registryService.ensureSeeded();
        String scopedContractId = body.resolvedContractId();
        int topK = body.resolvedTopK();

        MlRetrievalResponse retrieval = pythonMlClient.retrieveContext(body.question().trim(), topK, scopedContractId);
        List<CitedClauseDto> citedClauses = retrieval != null && retrieval.clauses() != null ? retrieval.clauses() : List.of();
        List<GraphPathDto> graphPaths = retrieval != null && retrieval.graphPaths() != null ? retrieval.graphPaths() : List.of();

        try {
            GeminiSynthesisService.SynthesisResult synthesis = geminiSynthesisService.synthesize(body.question().trim(), citedClauses);
            Map<String, Object> m = retrieval != null && retrieval.metrics() != null ? retrieval.metrics() : Map.of();
            QueryMetrics metrics = new QueryMetrics(
                    m.get("retrievalLatencyMs") instanceof Number n ? n.doubleValue() : 0.0,
                    synthesis.synthesisLatencyMs(),
                    m.get("candidateCount") instanceof Number n ? n.intValue() : 0,
                    m.get("graphExpandedCount") instanceof Number n ? n.intValue() : 0
            );
            return ResponseEntity.ok(new QueryResponse(
                    body.question().trim(),
                    scopedContractId,
                    synthesis.answer(),
                    synthesis.refused(),
                    citedClauses,
                    graphPaths,
                    metrics
            ));
        } catch (IllegalStateException ex) {
            int status = ex.getMessage().contains("GEMINI_API_KEY") ? 503 : 500;
            return ResponseEntity.status(status).body(Map.of("error", ex.getMessage()));
        }
    }

    @GetMapping("/graph")
    public Map<String, Object> getGraph(
            @RequestParam(name = "contractId", required = false) String contractId,
            @RequestParam(name = "maxClauses", defaultValue = "48") int maxClauses
    ) {
        int clamped = Math.min(Math.max(maxClauses, 5), 120);
        return registryService.getGraphSnapshot(contractId, clamped);
    }

    @GetMapping("/benchmarks")
    public Map<String, Object> getBenchmarks() {
        return registryService.getBenchmarks();
    }
}
