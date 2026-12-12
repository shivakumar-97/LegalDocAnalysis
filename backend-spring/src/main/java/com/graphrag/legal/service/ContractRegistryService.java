package com.graphrag.legal.service;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.graphrag.legal.model.Models.*;
import jakarta.annotation.PostConstruct;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;

@Service
public class ContractRegistryService {

    private record SeedSpec(String id, String title, String filename, String split, int pageCount, String rawText) {}
    public record PersistedCorpus(List<ContractDto> contracts, List<ClauseDto> clauses) {}

    private static final List<SeedSpec> CUAD_SEEDS = List.of(
            new SeedSpec(
                    "FuseMedicalInc_20190321_10-K_EX-10.43_11575454_EX-10.43_Distributor Agreement",
                    "FuseMedicalInc Distributor Agreement (EX-10.43)",
                    "FuseMedicalInc_20190321_10-K_EX-10.43.pdf",
                    "test",
                    18,
                    """
                    1.1 Parties and Appointment.
                    This Distributor Agreement is entered into as of March 21, 2019 by and between Fuse Medical, Inc. ("Supplier") and Maxim Surgical LLC ("Distributor"), together with their respective Affiliates.

                    2.1 Territory and Exclusivity.
                    Subject to the terms of this Agreement, Supplier hereby grants to Distributor an exclusive right to market, promote, and distribute the Products within the Territory (Texas, Delaware, and New York), and Supplier shall not appoint any competing third-party distributor in the Territory during the Initial Term.

                    3.1 Distributor Obligations and Anti-Assignment.
                    The Distributor shall not assign, transfer, mortgage, charge, declare a trust of or otherwise deal in any manner with this agreement or any of its rights and obligations hereunder, except to a Permitted Assignee with prior written consent of Supplier.

                    4.1 Minimum Purchase Commitment.
                    Distributor agrees to satisfy an annual minimum purchase commitment of $1,250,000 USD during each contract year; failure to achieve 85% of such minimum purchase requirement shall entitle Supplier to convert the Territory to non-exclusive.

                    5.1 Non-Compete Covenant.
                    During the Term and for a period of 2 years following expiration or termination, Distributor shall not directly or indirectly engage in any competing business or manufacture, distribute, or solicit customers for products competitive with Supplier's Products in the Territory.

                    7.1 Indemnification and Uncapped Liability.
                    Distributor shall indemnify, defend, and hold harmless Supplier and its Affiliates from all losses, damages, claims, liabilities, and expenses without limitation arising out of Distributor's unauthorized representations, negligence, or breach of compliance obligations.

                    8.1 Audit Rights.
                    Supplier shall have the right to audit and inspect the books and records of Distributor once per calendar year upon 15 days prior written notice during normal business hours.

                    9.1 Governing Law.
                    This Agreement shall be governed by and construed in accordance with the laws of the State of Delaware, without regard to conflict of law principles.
                    """
            ),
            new SeedSpec(
                    "rathgibson0303088kex101",
                    "RathGibson Asset Purchase Agreement (EX-10.1)",
                    "rathgibson0303088kex101.pdf",
                    "test",
                    42,
                    """
                    1.1 Parties and Transaction.
                    This Asset Purchase Agreement is dated as of March 3, 2008 by and between RathGibson, Inc. ("Seller") and Greenville Tube Company LLC ("Buyer"), with respect to the manufacturing facility in Delaware.

                    3.2 Cap On Liability and Basket.
                    Notwithstanding anything to the contrary herein, Seller's aggregate liability for indemnification claims under Section 7.2 shall not exceed $5,000,000 USD, provided that breaches involving fraud or uncapped liability for environmental claims shall not be limited by such cap.

                    4.4 Non-Compete and Non-Solicitation.
                    For a period of 3 years following the Closing Date, Seller and its Affiliates shall not directly or indirectly engage in any competing specialty tubing business in the United States or solicit any customer or employee of the acquired business.

                    5.1 Audit Rights and Tax Records.
                    Buyer and Seller shall retain all tax and accounting books and records for 7 years and grant reasonable audit rights to inspect such records upon 10 days written notice.

                    8.1 Governing Law and Venue.
                    This Agreement shall be governed by and construed in accordance with the laws of the State of New York, and the parties submit to the exclusive jurisdiction of state and federal courts in New York.

                    9.11 Assignment.
                    Neither this Agreement nor any of any party's rights or obligations hereunder may be assigned or delegated, in whole or in part, by operation of law or otherwise, without the prior written consent of the other party, except to a Permitted Assignee in connection with a Change of Control.
                    """
            ),
            new SeedSpec(
                    "Bravatek_Solutions_Distributor_Agreement",
                    "Bravatek Solutions Enterprise Distributor Agreement",
                    "Bravatek_Solutions_Distributor_Agreement.pdf",
                    "test",
                    16,
                    """
                    1.1 Agreement Parties and Effective Date.
                    This Enterprise Distributor Agreement is made and entered into as of June 15, 2021 by and between Bravatek Solutions, Inc. ("Supplier") and Apex Federal Technologies Corp. ("Distributor") for the United States federal Territory.

                    3.1 Termination for Convenience.
                    Either party may terminate this Agreement for convenience without cause by providing 60-day non-cause written notice to the other party; provided that termination shall not affect accrued payment obligations.

                    5.1 Limitation of Liability.
                    In no event shall either party be liable for any consequential, incidental, or punitive damages, and aggregate liability under this Agreement shall not exceed the total fees paid by Distributor in the preceding 12 months.

                    7.1 Insurance Requirements.
                    Distributor shall maintain commercial general liability insurance and cyber liability insurance coverage of at least $2,000,000 USD per occurrence and furnish a certificate of insurance annually.

                    8.1 Governing Law.
                    This Agreement shall be governed by the laws of the State of Texas.
                    """
            ),
            new SeedSpec(
                    "LIMEENERGYCO_09_09_1999-EX-10-DISTRIBUTOR",
                    "Lime Energy Co. Regional Distributor Agreement (EX-10)",
                    "LIMEENERGYCO_09_09_1999-EX-10-DISTRIBUTOR.pdf",
                    "val",
                    22,
                    """
                    1.1 Parties and Effective Date.
                    This Regional Distributor Agreement is entered into on September 9, 1999 by and between Lime Energy Co. ("Manufacturer") and Midwest Energy Partners LLC ("Distributor").

                    3.1 Right of First Refusal (ROFR).
                    Before Manufacturer appoints any additional distributor in adjacent Territory states, Manufacturer grants Distributor a 30-day right of first refusal (ROFR) to match third-party distribution terms.

                    4.1 Renewal Term and Notice.
                    This Agreement shall automatically renew for successive 1 year renewal periods unless either party provides at least 90 days prior written notice before the expiration date.
                    """
            ),
            new SeedSpec(
                    "WHITESMOKE_INC_11_08_2011-EX-10.26",
                    "WhiteSmoke Inc. Software License & Revenue Share (EX-10.26)",
                    "WHITESMOKE_INC_11_08_2011-EX-10.26.pdf",
                    "train",
                    24,
                    """
                    1.1 Parties and Software Scope.
                    This Software License and Revenue Sharing Agreement is dated November 8, 2011 between WhiteSmoke, Inc. ("Licensor") and Global Digital Distribution Ltd. ("Licensee").

                    3.1 Revenue and Profit Sharing.
                    Licensee shall pay Licensor revenue sharing royalties of 35% of Net Collected Revenue on a monthly basis, reconciled within 15 days after month-end, with late balances accruing 1.5% monthly interest.

                    5.1 Indemnification and Cap On Liability.
                    Licensor's aggregate liability for third-party IP infringement claims shall not exceed $500,000 USD, whereas Licensee provides uncapped liability indemnification for unauthorized Software redistribution.
                    """
            ),
            new SeedSpec(
                    "LohaCompanyltd_20191209_F-1_EX-10.1",
                    "Loha Company Ltd. Supply & Franchise Agreement (EX-10.1)",
                    "LohaCompanyltd_20191209_F-1_EX-10.1.pdf",
                    "train",
                    19,
                    """
                    1.1 Parties and Franchise Appointment.
                    This Supply and Franchise Agreement is entered into as of December 9, 2019 between Loha Company Ltd. ("Supplier") and Metro Retail Franchisee Corp. ("Franchisee").

                    2.1 Change of Control and Anti-Assignment.
                    Any Change of Control of Franchisee involving acquisition of more than 50% of voting equity shall be deemed a prohibited assignment unless Supplier provides prior written consent.

                    5.1 Governing Law.
                    This Agreement is governed by the laws of Singapore, and disputes shall be resolved in Singapore arbitration.
                    """
            )
    );

    private final PythonMlClient pythonMlClient;
    private final ObjectMapper objectMapper;
    private final Path storagePath;
    private final Map<String, ContractDto> contracts = new ConcurrentHashMap<>();
    private final Map<String, List<ClauseDto>> clausesByContract = new ConcurrentHashMap<>();
    private volatile boolean seeded = false;

    public ContractRegistryService(
            PythonMlClient pythonMlClient,
            ObjectMapper objectMapper,
            @Value("${storage.path:data/spring_contracts_store.json}") String storagePath
    ) {
        this.pythonMlClient = pythonMlClient;
        this.objectMapper = objectMapper;
        this.storagePath = Path.of(storagePath);
    }

    @PostConstruct
    public void trySeedOnStartup() {
        try {
            ensureSeeded();
        } catch (Exception ignored) {
            // Python ML container may still be warming up; ensureSeeded() retries lazily on first request.
        }
    }

    public synchronized void ensureSeeded() {
        if (seeded) return;

        if (Files.exists(storagePath)) {
            try {
                PersistedCorpus loaded = objectMapper.readValue(storagePath.toFile(), PersistedCorpus.class);
                if (loaded != null && loaded.contracts() != null && !loaded.contracts().isEmpty()) {
                    for (ContractDto c : loaded.contracts()) {
                        contracts.put(c.id(), c);
                    }
                    Map<String, List<ClauseDto>> grouped = new HashMap<>();
                    for (ClauseDto cl : loaded.clauses()) {
                        grouped.computeIfAbsent(cl.contractId(), k -> new ArrayList<>()).add(cl);
                    }
                    clausesByContract.putAll(grouped);
                    pythonMlClient.syncClauses(loaded.clauses());
                    seeded = true;
                    return;
                }
            } catch (Exception ignored) {
                contracts.clear();
                clausesByContract.clear();
            }
        }

        for (SeedSpec seed : CUAD_SEEDS) {
            IngestResponse res = pythonMlClient.ingestContractText(
                    seed.id(),
                    seed.title(),
                    seed.rawText(),
                    seed.filename(),
                    seed.pageCount(),
                    seed.split()
            );
            if (res != null && res.contract() != null) {
                ContractDto c = withTimestamp(res.contract());
                contracts.put(c.id(), c);
                clausesByContract.put(c.id(), res.clauses());
            }
        }
        saveToDisk();
        seeded = true;
    }

    private void saveToDisk() {
        try {
            Path parent = storagePath.getParent();
            if (parent != null && !Files.exists(parent)) {
                Files.createDirectories(parent);
            }
            PersistedCorpus payload = new PersistedCorpus(listContractsInternal(), fetchClausesInternal(null));
            Path tmp = storagePath.resolveSibling(storagePath.getFileName() + ".tmp");
            objectMapper.writerWithDefaultPrettyPrinter().writeValue(tmp.toFile(), payload);
            Files.move(tmp, storagePath, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
        } catch (IOException ignored) {
            // Non-fatal in read-only ephemeral containers
        }
    }

    public synchronized IngestResponse ingestContract(String id, String title, String rawText, String filename, int pageCount, String split) {
        ensureSeeded();
        String contractId = (id != null && !id.isBlank())
                ? id
                : title.replaceAll("[^a-zA-Z0-9._-]+", "_") + "_" + Long.toString(System.currentTimeMillis(), 36);

        IngestResponse res = pythonMlClient.ingestContractText(contractId, title, rawText, filename, pageCount, split);
        ContractDto contract = withTimestamp(res.contract());
        contracts.put(contract.id(), contract);
        clausesByContract.put(contract.id(), res.clauses());
        saveToDisk();
        return new IngestResponse(contract, res.clauses());
    }

    public synchronized boolean deleteContract(String contractId) {
        ensureSeeded();
        ContractDto removed = contracts.remove(contractId);
        if (removed == null) return false;
        clausesByContract.remove(contractId);
        pythonMlClient.syncClauses(fetchClausesInternal(null));
        saveToDisk();
        return true;
    }

    private List<ContractDto> listContractsInternal() {
        return contracts.values().stream()
                .sorted(Comparator.comparing(ContractDto::title))
                .toList();
    }

    private List<ClauseDto> fetchClausesInternal(String contractId) {
        if (contractId != null && !contractId.isBlank()) {
            return clausesByContract.getOrDefault(contractId, List.of());
        }
        return clausesByContract.values().stream()
                .flatMap(List::stream)
                .toList();
    }

    public List<ContractDto> listContracts() {
        ensureSeeded();
        return listContractsInternal();
    }

    public List<ClauseDto> fetchClauses(String contractId) {
        ensureSeeded();
        return fetchClausesInternal(contractId);
    }

    public Map<String, Object> getGraphSnapshot(String contractId, int maxClauses) {
        ensureSeeded();
        List<ContractDto> scopedContracts = (contractId != null && !contractId.isBlank() && contracts.containsKey(contractId))
                ? List.of(contracts.get(contractId))
                : listContractsInternal();

        List<ClauseDto> allClauses = fetchClausesInternal(contractId);
        List<ClauseDto> scopedClauses = allClauses.stream().limit(maxClauses).toList();

        List<Map<String, Object>> nodes = new ArrayList<>();
        List<Map<String, Object>> edges = new ArrayList<>();
        Map<String, Integer> visibleEntityDegree = new LinkedHashMap<>();
        Map<String, ExtractedEntity> visibleEntityMeta = new LinkedHashMap<>();

        for (ClauseDto cl : scopedClauses) {
            for (ExtractedEntity ent : cl.entities()) {
                visibleEntityDegree.merge(ent.id(), 1, Integer::sum);
                visibleEntityMeta.putIfAbsent(ent.id(), ent);
            }
        }

        for (ContractDto c : scopedContracts) {
            nodes.add(Map.of(
                    "id", "contract:" + c.id(),
                    "label", c.title(),
                    "nodeType", "Contract",
                    "contractId", c.id()
            ));
        }

        Set<String> addedEntityIds = new HashSet<>();
        for (ClauseDto cl : scopedClauses) {
            String clNodeId = "clause:" + cl.id();
            nodes.add(Map.of(
                    "id", clNodeId,
                    "label", cl.heading(),
                    "nodeType", "Clause",
                    "riskLevel", cl.riskLevel().name(),
                    "clauseType", cl.clauseType(),
                    "contractId", cl.contractId(),
                    "text", cl.text()
            ));
            edges.add(Map.of(
                    "source", "contract:" + cl.contractId(),
                    "target", clNodeId,
                    "type", "HAS_CLAUSE"
            ));
            for (ExtractedEntity ent : cl.entities()) {
                String entNodeId = "entity:" + ent.id();
                if (addedEntityIds.add(entNodeId)) {
                    nodes.add(Map.of(
                            "id", entNodeId,
                            "label", ent.name(),
                            "nodeType", "Entity",
                            "entityType", ent.type(),
                            "inDegree", visibleEntityDegree.getOrDefault(ent.id(), 1)
                    ));
                }
                edges.add(Map.of(
                        "source", clNodeId,
                        "target", entNodeId,
                        "type", "MENTIONS"
                ));
            }
        }

        int hasClauseCount = allClauses.size();
        int mentionsCount = 0;
        Map<String, Integer> allEntityHubCounts = new HashMap<>();
        Map<String, String> allEntityTypes = new HashMap<>();
        for (ClauseDto cl : allClauses) {
            mentionsCount += cl.entities().size();
            for (ExtractedEntity ent : cl.entities()) {
                allEntityHubCounts.merge(ent.name(), 1, Integer::sum);
                allEntityTypes.putIfAbsent(ent.name(), ent.type());
            }
        }

        List<Map<String, Object>> entityHubs = allEntityHubCounts.entrySet().stream()
                .sorted((a, b) -> Integer.compare(b.getValue(), a.getValue()))
                .limit(12)
                .map(e -> Map.<String, Object>of(
                        "name", e.getKey(),
                        "type", allEntityTypes.getOrDefault(e.getKey(), "ENTITY"),
                        "mentions", e.getValue()
                ))
                .toList();

        int contractNodes = scopedContracts.size();
        int clauseNodes = allClauses.size();
        int entityNodes = allEntityHubCounts.size();
        double avgClausesPerContract = contractNodes > 0
                ? Math.round(((double) clauseNodes / contractNodes) * 100.0) / 100.0
                : 0.0;
        double avgEntitiesPerClause = clauseNodes > 0
                ? Math.round(((double) mentionsCount / clauseNodes) * 100.0) / 100.0
                : 0.0;

        Map<String, Object> stats = new LinkedHashMap<>();
        stats.put("totalNodes", contractNodes + clauseNodes + entityNodes);
        stats.put("totalEdges", hasClauseCount + mentionsCount);
        stats.put("contractNodes", contractNodes);
        stats.put("clauseNodes", clauseNodes);
        stats.put("entityNodes", entityNodes);
        stats.put("mentionsEdges", mentionsCount);
        stats.put("hasClauseEdges", hasClauseCount);
        stats.put("avgClausesPerContract", avgClausesPerContract);
        stats.put("avgEntitiesPerClause", avgEntitiesPerClause);
        stats.put("entityHubs", entityHubs);

        return Map.of("nodes", nodes, "edges", edges, "stats", stats);
    }

    public Map<String, Object> getBenchmarks() {
        Map<String, Object> graph = getGraphSnapshot(null, 48);

        Map<String, Object> dataset = new LinkedHashMap<>();
        dataset.put("name", "Contract Understanding Atticus Dataset (CUAD)");
        dataset.put("totalContracts", 510);
        dataset.put("totalAnnotations", 28031);
        dataset.put("labeledPositiveClauses", 13823);
        dataset.put("negativeQueries", 14208);
        dataset.put("totalCategories", 41);
        dataset.put("categoryBreakdown", Map.of("high", 12, "medium", 14, "low", 15));
        dataset.put("splitCounts", Map.of(
                "trainContracts", 357,
                "trainClauses", 9787,
                "valContracts", 76,
                "valClauses", 2006,
                "testContracts", 77,
                "testClauses", 2030
        ));
        dataset.put("wordCountStats", Map.of(
                "median", 31.0,
                "mean", 40.7,
                "max", 479,
                "skewness", 2.47,
                "kurtosis", 10.68
        ));

        Map<String, Object> bilstmPerformance = new LinkedHashMap<>();
        bilstmPerformance.put("testSetSize", 1963);
        bilstmPerformance.put("overallAccuracy", 86.65);
        bilstmPerformance.put("macroF1", 0.8611);
        bilstmPerformance.put("weightedF1", 0.8658);
        bilstmPerformance.put("perClass", List.of(
                Map.of("riskClass", "Low", "precision", 0.98, "recall", 0.96, "f1Score", 0.97, "support", 723),
                Map.of("riskClass", "Medium", "precision", 0.80, "recall", 0.82, "f1Score", 0.81, "support", 639),
                Map.of("riskClass", "High", "precision", 0.81, "recall", 0.80, "f1Score", 0.80, "support", 601)
        ));
        bilstmPerformance.put("confusionMatrix", List.of(
                List.of(697, 18, 8),
                List.of(10, 526, 103),
                List.of(7, 116, 478)
        ));
        bilstmPerformance.put("modelComparison", List.of(
                Map.of("approach", "Bi-LSTM + GraphRAG (Proposed)", "year", 2026, "dataset", "CUAD", "precision", 0.86, "recall", 0.86, "f1Score", 0.8611, "accuracy", 86.65),
                Map.of("approach", "Legal-BERT", "year", 2026, "dataset", "Legal Contract Clauses", "precision", 0.87, "recall", 0.84, "f1Score", 0.85, "accuracy", 85.0),
                Map.of("approach", "BERT-based Risk Classification", "year", 2022, "dataset", "Construction Specs", "precision", 0.83, "recall", 0.83, "f1Score", 0.83, "accuracy", 83.0),
                Map.of("approach", "Legal-T5 + Law-GPT + K-Means", "year", 2025, "dataset", "CUAD", "precision", 0.85, "recall", 0.77, "f1Score", 0.80, "accuracy", 80.0)
        ));

        return Map.of(
                "dataset", dataset,
                "bilstmPerformance", bilstmPerformance,
                "riskMultipliers", Map.of("HIGH", 1.2, "MEDIUM", 1.05, "LOW", 0.9),
                "liveCorpusStats", graph.get("stats")
        );
    }

    private static ContractDto withTimestamp(ContractDto c) {
        String ts = (c.uploadedAt() == null || c.uploadedAt().isBlank()) ? Instant.now().toString() : c.uploadedAt();
        return new ContractDto(c.id(), c.title(), c.filename(), c.split(), ts, c.pageCount(), c.clauseCount(), c.riskSummary());
    }
}
