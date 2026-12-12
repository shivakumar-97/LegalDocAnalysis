package com.graphrag.legal.service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.graphrag.legal.model.Models.CitedClauseDto;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.Map;

@Service
public class GeminiSynthesisService {

    public static final String REFUSAL_MESSAGE = "I cannot answer this based on the provided context.";

    public record SynthesisResult(String answer, boolean refused, double synthesisLatencyMs) {}

    private final String apiKey;
    private final String model;
    private final String llmProvider;
    private final String ollamaBaseUrl;
    private final String ollamaModel;
    private final ObjectMapper objectMapper;
    private final HttpClient httpClient;

    public GeminiSynthesisService(
            @Value("${gemini.api.key:}") String apiKey,
            @Value("${gemini.api.model:gemini-4-hydrogen}") String model,
            @Value("${llm.provider:auto}") String llmProvider,
            @Value("${ollama.base.url:http://localhost:11434}") String ollamaBaseUrl,
            @Value("${ollama.model:llama3.1}") String ollamaModel,
            ObjectMapper objectMapper
    ) {
        this.apiKey = apiKey != null ? apiKey.trim() : "";
        this.model = model;
        this.llmProvider = llmProvider != null ? llmProvider.trim().toLowerCase() : "auto";
        this.ollamaBaseUrl = ollamaBaseUrl != null ? ollamaBaseUrl.replaceAll("/+$", "") : "http://localhost:11434";
        this.ollamaModel = ollamaModel != null ? ollamaModel.trim() : "llama3.1";
        this.objectMapper = objectMapper;
        this.httpClient = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(15))
                .build();
    }

    public SynthesisResult synthesize(String question, List<CitedClauseDto> clauses) {
        long startNs = System.nanoTime();

        if (clauses == null || clauses.isEmpty()) {
            double ms = Math.round(((System.nanoTime() - startNs) / 1_000_000.0) * 100.0) / 100.0;
            return new SynthesisResult(REFUSAL_MESSAGE, true, ms);
        }

        StringBuilder context = new StringBuilder();
        for (CitedClauseDto c : clauses) {
            context.append(String.format(
                    "[%d] Contract: %s | Heading: %s | Category: %s | Risk: %s (Multiplier %.2fx)%n%s%n%n",
                    c.citationNumber(),
                    c.contractTitle(),
                    c.heading(),
                    c.clauseType(),
                    c.riskLevel(),
                    c.riskMultiplier(),
                    c.text()
            ));
        }

        String systemInstruction = """
                You are an expert legal contract analyst powered by GraphRAG.
                Strict Grounding Rules:
                1. Answer the user's question using ONLY the numbered contract clauses provided in the Context below.
                2. Cite every factual claim inline using exact bracketed numbers like [1], [2], matching the provided clauses.
                3. Highlight material legal risk tiers (HIGH, MEDIUM, LOW) and specific named entities, dollar amounts, notice windows, or jurisdictions when present in the clauses.
                4. If the provided clauses do not contain enough evidence to answer the question, respond verbatim with: "I cannot answer this based on the provided context."
                5. Never fabricate terms, dates, numbers, or clauses outside the provided context.
                """;

        String prompt = "Context Clauses:\n" + context + "\nQuestion: " + question;

        boolean useOllama = "ollama".equals(llmProvider)
                || ("auto".equals(llmProvider) && apiKey.isEmpty() && !ollamaBaseUrl.isEmpty());

        try {
            String rawAnswer;
            if (useOllama) {
                try {
                    rawAnswer = callOllama(systemInstruction, prompt);
                } catch (Exception ollamaEx) {
                    if (!apiKey.isEmpty()) {
                        rawAnswer = callGemini(systemInstruction, prompt);
                    } else {
                        throw ollamaEx;
                    }
                }
            } else {
                rawAnswer = callGemini(systemInstruction, prompt);
            }

            String text = rawAnswer.trim();
            if (text.isEmpty()) {
                text = REFUSAL_MESSAGE;
            }
            boolean refused = text.toLowerCase().contains("cannot answer this based on the provided context");
            double ms = Math.round(((System.nanoTime() - startNs) / 1_000_000.0) * 100.0) / 100.0;
            return new SynthesisResult(text, refused, ms);
        } catch (Exception ex) {
            if (ex instanceof RuntimeException runtimeEx) {
                throw runtimeEx;
            }
            throw new IllegalStateException("Failed to call synthesis LLM: " + ex.getMessage(), ex);
        }
    }

    private String callGemini(String systemInstruction, String prompt) throws Exception {
        if (apiKey.isEmpty()) {
            throw new IllegalStateException("GEMINI_API_KEY is not configured on the server.");
        }

        Map<String, Object> body = Map.of(
                "systemInstruction", Map.of(
                        "parts", List.of(Map.of("text", systemInstruction))
                ),
                "contents", List.of(
                        Map.of(
                                "role", "user",
                                "parts", List.of(Map.of("text", prompt))
                        )
                ),
                "generationConfig", Map.of(
                        "thinkingConfig", Map.of("thinkingLevel", "LOW")
                )
        );

        String endpoint = String.format(
                "https://generativelanguage.googleapis.com/v1beta/models/%s:generateContent",
                model
        );

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(endpoint))
                .timeout(Duration.ofSeconds(45))
                .header("Content-Type", "application/json")
                .header("x-goog-api-key", apiKey)
                .header("User-Agent", "aistudio-build")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() >= 400) {
            throw new IllegalStateException("Gemini API request failed (" + response.statusCode() + "): " + response.body());
        }

        JsonNode root = objectMapper.readTree(response.body());
        StringBuilder answerBuilder = new StringBuilder();
        JsonNode parts = root.path("candidates").path(0).path("content").path("parts");
        if (parts.isArray()) {
            for (JsonNode part : parts) {
                if (part.hasNonNull("text")) {
                    answerBuilder.append(part.get("text").asText());
                }
            }
        }
        return answerBuilder.toString();
    }

    private String callOllama(String systemInstruction, String prompt) throws Exception {
        Map<String, Object> body = Map.of(
                "model", ollamaModel,
                "stream", false,
                "messages", List.of(
                        Map.of("role", "system", "content", systemInstruction),
                        Map.of("role", "user", "content", prompt)
                ),
                "options", Map.of("temperature", 0.1)
        );

        HttpRequest request = HttpRequest.newBuilder()
                .uri(URI.create(ollamaBaseUrl + "/api/chat"))
                .timeout(Duration.ofSeconds(90))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(objectMapper.writeValueAsString(body)))
                .build();

        HttpResponse<String> response = httpClient.send(request, HttpResponse.BodyHandlers.ofString());
        if (response.statusCode() >= 400) {
            throw new IllegalStateException("Ollama Llama 3.1 request failed (" + response.statusCode() + "): " + response.body());
        }

        JsonNode root = objectMapper.readTree(response.body());
        return root.path("message").path("content").asText("");
    }
}
