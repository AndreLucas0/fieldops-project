package com.codemind.fieldops.synchronization.controller;

import static org.assertj.core.api.Assertions.assertThat;

import com.codemind.fieldops.FieldopsApplication;
import com.codemind.fieldops.TestcontainersConfiguration;
import com.codemind.fieldops.client.domain.Client;
import com.codemind.fieldops.client.domain.ClientStatus;
import com.codemind.fieldops.client.repository.ClientRepository;
import com.codemind.fieldops.inspection.domain.Inspection;
import com.codemind.fieldops.inspection.domain.InspectionPriority;
import com.codemind.fieldops.inspection.domain.InspectionStatus;
import com.codemind.fieldops.inspection.domain.ItemSnapshot;
import com.codemind.fieldops.inspection.repository.InspectionRepository;
import com.codemind.fieldops.inspection.repository.InspectionResponseRepository;
import com.codemind.fieldops.inspection.repository.ItemSnapshotRepository;
import com.codemind.fieldops.nonconformity.domain.NonConformity;
import com.codemind.fieldops.nonconformity.domain.NonConformitySeverity;
import com.codemind.fieldops.nonconformity.domain.NonConformityStatus;
import com.codemind.fieldops.nonconformity.repository.NonConformityRepository;
import com.codemind.fieldops.synchronization.domain.SyncOperationStatus;
import com.codemind.fieldops.shared.audit.AuditEventRepository;
import com.codemind.fieldops.shared.security.JwtClaims;
import com.codemind.fieldops.site.domain.InspectionSite;
import com.codemind.fieldops.site.domain.SiteStatus;
import com.codemind.fieldops.site.repository.InspectionSiteRepository;
import com.codemind.fieldops.synchronization.repository.SyncOperationRepository;
import com.codemind.fieldops.template.domain.InspectionTemplate;
import com.codemind.fieldops.template.domain.ResponseType;
import com.codemind.fieldops.template.domain.TemplateItem;
import com.codemind.fieldops.template.domain.TemplateSection;
import com.codemind.fieldops.template.domain.TemplateStatus;
import com.codemind.fieldops.template.domain.TemplateVersion;
import com.codemind.fieldops.template.repository.InspectionTemplateRepository;
import com.codemind.fieldops.template.repository.TemplateVersionRepository;
import com.codemind.fieldops.user.domain.User;
import com.codemind.fieldops.user.domain.UserRole;
import com.codemind.fieldops.user.domain.UserStatus;
import com.codemind.fieldops.user.repository.UserRepository;
import java.time.Instant;
import java.util.List;
import java.util.UUID;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.oauth2.jose.jws.MacAlgorithm;
import org.springframework.security.oauth2.jwt.JwsHeader;
import org.springframework.security.oauth2.jwt.JwtClaimsSet;
import org.springframework.security.oauth2.jwt.JwtEncoder;
import org.springframework.security.oauth2.jwt.JwtEncoderParameters;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.assertj.MockMvcTester;

/**
 * AC-SYNC via {@code POST /mobile/sync/push}: successful send, idempotent
 * resend, partial-batch failure and version conflict (RN-067, RN-068,
 * RN-069, RN-070, RN-073, RN-075, RN-076, RN-078, UC-14).
 */
@Import(TestcontainersConfiguration.class)
@SpringBootTest(classes = FieldopsApplication.class)
@AutoConfigureMockMvc
@ActiveProfiles("local")
class SyncPushControllerIT {

    @Autowired private MockMvcTester mvc;
    @Autowired private SyncOperationRepository syncOperationRepository;
    @Autowired private AuditEventRepository auditEventRepository;
    @Autowired private NonConformityRepository nonConformityRepository;
    @Autowired private InspectionResponseRepository inspectionResponseRepository;
    @Autowired private ItemSnapshotRepository itemSnapshotRepository;
    @Autowired private InspectionRepository inspectionRepository;
    @Autowired private InspectionTemplateRepository templateRepository;
    @Autowired private TemplateVersionRepository templateVersionRepository;
    @Autowired private InspectionSiteRepository siteRepository;
    @Autowired private ClientRepository clientRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtEncoder jwtEncoder;

    private User technicianUser;
    private User otherTechnicianUser;
    private String technicianToken;
    private String adminToken;
    private Client testClient;
    private InspectionSite testSite;
    private TemplateVersion activeTemplateVersion;
    private Inspection draftInspection;
    private ItemSnapshot requiredSnapshot;

    @BeforeEach
    void setUp() {
        cleanDatabase();

        User adminUser = userRepository.save(newUser("Admin", "admin.sync@fieldops.local", UserRole.ADMIN));
        technicianUser = userRepository.save(newUser("Technician", "tech.sync@fieldops.local", UserRole.TECHNICIAN));
        otherTechnicianUser =
            userRepository.save(newUser("Other Technician", "other.sync@fieldops.local", UserRole.TECHNICIAN));
        adminToken = mintAccessToken(adminUser);
        technicianToken = mintAccessToken(technicianUser);

        testClient = clientRepository.save(Client.builder().name("Sync Client").status(ClientStatus.ACTIVE).build());
        testSite =
            siteRepository.save(InspectionSite.builder().client(testClient).name("Sync Site").status(SiteStatus.ACTIVE).build());

        InspectionTemplate template = templateRepository.save(InspectionTemplate.builder()
            .title("Sync Template")
            .description("For sync tests")
            .category("Testing")
            .status(TemplateStatus.ACTIVE)
            .currentVersion(1)
            .createdBy(adminUser)
            .build());

        TemplateVersion version = TemplateVersion.builder()
            .template(template)
            .versionNumber(1)
            .titleSnapshot("Sync Template")
            .descriptionSnapshot("For sync tests")
            .publishedBy(adminUser)
            .publishedAt(Instant.now())
            .activeForNewInspections(true)
            .build();

        TemplateSection section =
            TemplateSection.builder().templateVersion(version).title("Section 1").displayOrder(1).build();

        TemplateItem item = TemplateItem.builder()
            .section(section)
            .title("Item 1")
            .responseType(ResponseType.BOOLEAN)
            .required(false)
            .observationRequiredOnFailure(false)
            .evidenceRequiredOnFailure(false)
            .displayOrder(1)
            .build();

        section.setItems(List.of(item));
        version.setSections(List.of(section));
        activeTemplateVersion = templateVersionRepository.save(version);

        draftInspection = inspectionRepository.save(Inspection.builder()
            .templateVersion(activeTemplateVersion)
            .client(testClient)
            .site(testSite)
            .technician(technicianUser)
            .createdBy(adminUser)
            .priority(InspectionPriority.MEDIUM)
            .status(InspectionStatus.DRAFT)
            .scheduledFor(Instant.now().plusSeconds(3600))
            .build());

        requiredSnapshot = itemSnapshotRepository.save(ItemSnapshot.builder()
            .inspection(draftInspection)
            .sectionTitle("Section 1")
            .sectionOrder(1)
            .itemTitle("Item 1")
            .responseType("BOOLEAN")
            .required(false)
            .itemOrder(1)
            .build());
    }

    private User newUser(String name, String email, UserRole role) {
        return User.builder()
            .name(name)
            .email(email)
            .passwordHash(passwordEncoder.encode("S3nhaSegura!"))
            .role(role)
            .status(UserStatus.ACTIVE)
            .build();
    }

    // sync_operations rows reference users: leaving them behind breaks the user cleanup of the
    // IT classes that run next (ITORDER-001).
    @AfterEach
    void tearDown() {
        cleanDatabase();
    }

    private void cleanDatabase() {
        syncOperationRepository.deleteAll();
        auditEventRepository.deleteAll();
        nonConformityRepository.deleteAll();
        inspectionResponseRepository.deleteAll();
        itemSnapshotRepository.deleteAll();
        inspectionRepository.deleteAll();
        templateVersionRepository.deleteAll();
        templateRepository.deleteAll();
        siteRepository.deleteAll();
        clientRepository.deleteAll();
        userRepository.deleteAll();
    }

    private String mintAccessToken(User user) {
        Instant now = Instant.now();
        JwtClaimsSet claims = JwtClaimsSet.builder()
            .subject(user.getId().toString())
            .issuedAt(now)
            .expiresAt(now.plusSeconds(900))
            .claim(JwtClaims.TOKEN_USE, JwtClaims.TOKEN_USE_ACCESS)
            .claim(JwtClaims.ROLE, user.getRole().name())
            .claim(JwtClaims.EMAIL, user.getEmail())
            .build();
        JwsHeader header = JwsHeader.with(MacAlgorithm.HS256).build();
        return jwtEncoder.encode(JwtEncoderParameters.from(header, claims)).getTokenValue();
    }

    private String bearer(String token) {
        return "Bearer " + token;
    }

    private String pushPayload(String operationId, String entityType, String entityId, String operationType,
            String baseVersion, String payloadJson) {
        return """
            {
              "deviceId": "%s",
              "operations": [
                {
                  "operationId": "%s",
                  "entityType": "%s",
                  "entityId": "%s",
                  "operationType": "%s",
                  "baseVersion": %s,
                  "payload": %s
                }
              ]
            }""".formatted(UUID.randomUUID(), operationId, entityType, entityId, operationType, baseVersion,
            payloadJson);
    }

    // ---- Successful push (RN-069, RN-073) ----

    @Test
    void startTransitionSentThroughPushIsAppliedAndInspectionMovesToInProgress() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION", draftInspection.getId().toString(), "UPSERT", "null",
            """
            {"status": "IN_PROGRESS", "startedAtDevice": "2026-08-26T10:00:00Z"}""");

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("APPLIED");

        Inspection reloaded = inspectionRepository.findById(draftInspection.getId()).orElseThrow();
        assertThat(reloaded.getStatus()).isEqualTo(InspectionStatus.IN_PROGRESS);
    }

    // ---- Idempotent resend (RN-067, RN-068) ----

    @Test
    void resendingTheSameOperationIdReturnsAlreadyAppliedAndDoesNotReapply() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION", draftInspection.getId().toString(), "UPSERT", "null",
            """
            {"status": "IN_PROGRESS", "startedAtDevice": "2026-08-26T10:00:00Z"}""");

        mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload)
            .exchange();

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("ALREADY_APPLIED");

        assertThat(syncOperationRepository.count()).isEqualTo(1);
    }

    // ---- Partial batch failure (RN-070) ----

    @Test
    void oneOperationRejectedInABatchDoesNotRollBackOthersAlreadyApplied() {
        String firstOperationId = UUID.randomUUID().toString();
        String secondOperationId = UUID.randomUUID().toString();
        String batchPayload = """
            {
              "deviceId": "%s",
              "operations": [
                {
                  "operationId": "%s",
                  "entityType": "INSPECTION",
                  "entityId": "%s",
                  "operationType": "UPSERT",
                  "payload": {"status": "IN_PROGRESS", "startedAtDevice": "2026-08-26T10:00:00Z"}
                },
                {
                  "operationId": "%s",
                  "entityType": "INSPECTION",
                  "entityId": "%s",
                  "operationType": "DELETE",
                  "payload": {}
                }
              ]
            }""".formatted(UUID.randomUUID(), firstOperationId, draftInspection.getId(), secondOperationId,
            draftInspection.getId());

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(batchPayload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("APPLIED");

        Inspection reloaded = inspectionRepository.findById(draftInspection.getId()).orElseThrow();
        assertThat(reloaded.getStatus()).isEqualTo(InspectionStatus.IN_PROGRESS);
    }

    // ---- Version conflict (RN-075, RN-076) ----

    @Test
    void staleBaseVersionOnInspectionResponseIsReportedAsConflict() {
        String firstOperationId = UUID.randomUUID().toString();
        String upsertPayload = pushPayload(firstOperationId, "INSPECTION_RESPONSE", requiredSnapshot.getId().toString(),
            "UPSERT", "null",
            """
            {"inspectionId": "%s", "valueBoolean": true}""".formatted(draftInspection.getId()));

        mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(upsertPayload)
            .exchange();

        String conflictingOperationId = UUID.randomUUID().toString();
        String conflictingPayload = pushPayload(conflictingOperationId, "INSPECTION_RESPONSE",
            requiredSnapshot.getId().toString(), "UPSERT", "99",
            """
            {"inspectionId": "%s", "valueBoolean": false}""".formatted(draftInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(conflictingPayload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("CONFLICT");
    }

    // ---- Ownership / evidence-not-supported (RN-078) ----

    @Test
    void technicianCannotPushOperationsForAnInspectionTheyDoNotOwn() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION", draftInspection.getId().toString(), "UPSERT", "null",
            """
            {"status": "IN_PROGRESS"}""");

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(mintAccessToken(otherTechnicianUser)))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("RN-004, AC-SECURITY - técnico não cria não conformidade via sync na inspeção de outro técnico")
    void technicianCannotPushNonConformityCreationForAnInspectionTheyDoNotOwn() {
        String payload = pushPayload(UUID.randomUUID().toString(), "NON_CONFORMITY", UUID.randomUUID().toString(),
            "UPSERT", "null", """
            {"inspectionId": "%s", "title": "Intruder NC", "description": "x", "severity": "LOW"}"""
                .formatted(draftInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(mintAccessToken(otherTechnicianUser)))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .satisfies(json -> {
                assertThat(json).extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
                assertThat(json).extractingPath("$.results[0].error.code").asString()
                    .isEqualTo("SYNC_INSPECTION_NOT_OWNED");
            });
        assertThat(nonConformityRepository.count()).isZero();
    }

    @Test
    @DisplayName("RN-004, AC-SECURITY - técnico não altera via sync a não conformidade de outro técnico")
    void technicianCannotPushNonConformityUpdateForAnInspectionTheyDoNotOwn() {
        NonConformity ownerNc = nonConformityRepository.save(NonConformity.builder()
            .id(UUID.randomUUID())
            .inspection(draftInspection)
            .reportedBy(technicianUser)
            .title("Owner NC")
            .description("Reported by the assigned technician")
            .severity(NonConformitySeverity.LOW)
            .status(NonConformityStatus.OPEN)
            .build());
        String payload = pushPayload(UUID.randomUUID().toString(), "NON_CONFORMITY", ownerNc.getId().toString(),
            "UPSERT", "null", """
            {"inspectionId": "%s", "title": "Tampered", "description": "x", "severity": "LOW"}"""
                .formatted(draftInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(mintAccessToken(otherTechnicianUser)))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .satisfies(json -> {
                assertThat(json).extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
                assertThat(json).extractingPath("$.results[0].error.code").asString()
                    .isEqualTo("SYNC_INSPECTION_NOT_OWNED");
            });
        assertThat(nonConformityRepository.findById(ownerNc.getId()).orElseThrow().getTitle()).isEqualTo("Owner NC");
    }

    @Test
    void evidenceEntityTypeIsRejectedBecauseItMustTravelThroughTheUploadEndpoint() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "EVIDENCE", UUID.randomUUID().toString(), "UPSERT", "null", "{}");

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
    }

    @Test
    void adminCannotUsePushEndpointReservedForMobileTechnicians() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION", draftInspection.getId().toString(), "UPSERT", "null",
            """
            {"status": "IN_PROGRESS"}""");

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(adminToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatus(HttpStatus.FORBIDDEN);
    }

    @Test
    void anonymousCannotPush() {
        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION", draftInspection.getId().toString(), "UPSERT", "null",
            """
            {"status": "IN_PROGRESS"}""");

        assertThat(mvc.post().uri("/mobile/sync/push")
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatus(HttpStatus.UNAUTHORIZED);
    }

    // ---- Lock responses via sync on APPROVED inspection (RN-082) ----

    @Test
    void syncResponseOnApprovedInspectionIsRejected() {
        Inspection approvedInspection = inspectionRepository.save(Inspection.builder()
            .templateVersion(activeTemplateVersion)
            .client(testClient)
            .site(testSite)
            .technician(technicianUser)
            .createdBy(technicianUser)
            .priority(InspectionPriority.MEDIUM)
            .status(InspectionStatus.APPROVED)
            .scheduledFor(Instant.now().plusSeconds(3600))
            .startedAtServer(Instant.now())
            .build());

        ItemSnapshot snapshot = itemSnapshotRepository.save(ItemSnapshot.builder()
            .inspection(approvedInspection)
            .sectionTitle("Section 1")
            .sectionOrder(1)
            .itemTitle("Item 1")
            .responseType("BOOLEAN")
            .required(false)
            .itemOrder(1)
            .build());

        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION_RESPONSE", snapshot.getId().toString(), "UPSERT", "null",
            """
            {"inspectionId": "%s", "valueBoolean": true}""".formatted(approvedInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
    }

    @Test
    @DisplayName("RN-082 - sync não registra não conformidade em inspeção aprovada")
    void syncNonConformityOnApprovedInspectionIsRejected() {
        Inspection approvedInspection = inspectionRepository.save(Inspection.builder()
            .templateVersion(activeTemplateVersion)
            .client(testClient)
            .site(testSite)
            .technician(technicianUser)
            .createdBy(technicianUser)
            .priority(InspectionPriority.MEDIUM)
            .status(InspectionStatus.APPROVED)
            .scheduledFor(Instant.now().plusSeconds(3600))
            .startedAtServer(Instant.now())
            .build());
        String payload = pushPayload(UUID.randomUUID().toString(), "NON_CONFORMITY", UUID.randomUUID().toString(),
            "UPSERT", "null", """
            {"inspectionId": "%s", "title": "Late NC", "description": "x", "severity": "LOW"}"""
                .formatted(approvedInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .satisfies(json -> {
                assertThat(json).extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
                assertThat(json).extractingPath("$.results[0].error.code").asString()
                    .isEqualTo("NON_CONFORMITY_READ_ONLY_APPROVED_INSPECTION");
            });
        assertThat(nonConformityRepository.findByInspectionId(approvedInspection.getId())).isEmpty();
        // The rejection itself is recorded: the conflict did not mark the operation's transaction rollback-only.
        assertThat(syncOperationRepository.findAll())
            .anySatisfy(op -> assertThat(op.getErrorCode()).isEqualTo("NON_CONFORMITY_READ_ONLY_APPROVED_INSPECTION"));
    }

    @Test
    @DisplayName("RN-082 - sync não altera não conformidade de inspeção aprovada")
    void syncNonConformityUpdateOnApprovedInspectionIsRejected() {
        Inspection approvedInspection = inspectionRepository.save(Inspection.builder()
            .templateVersion(activeTemplateVersion)
            .client(testClient)
            .site(testSite)
            .technician(technicianUser)
            .createdBy(technicianUser)
            .priority(InspectionPriority.MEDIUM)
            .status(InspectionStatus.APPROVED)
            .scheduledFor(Instant.now().plusSeconds(3600))
            .startedAtServer(Instant.now())
            .build());
        NonConformity existing = nonConformityRepository.save(NonConformity.builder()
            .id(UUID.randomUUID())
            .inspection(approvedInspection)
            .reportedBy(technicianUser)
            .title("Approved NC")
            .description("Registered before approval")
            .severity(NonConformitySeverity.LOW)
            .status(NonConformityStatus.OPEN)
            .build());
        String payload = pushPayload(UUID.randomUUID().toString(), "NON_CONFORMITY", existing.getId().toString(),
            "UPSERT", "null", """
            {"inspectionId": "%s", "title": "Edited late", "description": "x", "severity": "LOW"}"""
                .formatted(approvedInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].error.code").asString()
            .isEqualTo("NON_CONFORMITY_READ_ONLY_APPROVED_INSPECTION");
        assertThat(nonConformityRepository.findById(existing.getId()).orElseThrow().getTitle()).isEqualTo("Approved NC");
    }

    @Test
    @DisplayName("NonConformityCreateRequest - NC do app com createdAtDevice é aplicada e guarda a data do aparelho")
    void nonConformityPushedByTheAppWithCreatedAtDeviceIsApplied() {
        // Payload exato de mobile/src/features/non-conformities/use-non-conformities.ts (openapi exige createdAtDevice).
        String ncId = UUID.randomUUID().toString();
        String body = """
            {
              "deviceId": "%s",
              "operations": [
                {"operationId": "%s", "entityType": "NON_CONFORMITY", "entityId": "%s", "operationType": "UPSERT",
                 "baseVersion": 0,
                 "payload": {"inspectionId": "%s", "title": "Vazamento", "description": "Óleo no piso",
                             "severity": "HIGH", "snapshotId": null, "createdAtDevice": "2026-08-26T10:05:00Z"}}
              ]
            }""".formatted(UUID.randomUUID(), UUID.randomUUID(), ncId, draftInspection.getId());

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(body))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("APPLIED");
        assertThat(nonConformityRepository.findById(UUID.fromString(ncId)).orElseThrow().getCreatedAtDevice())
            .isEqualTo(java.time.Instant.parse("2026-08-26T10:05:00Z"));
    }

    // ---- RN-070: a failing operation never breaks the batch ----

    @Test
    @DisplayName("RN-070 - operação rejeitada no domínio não derruba o lote e as demais são aplicadas")
    void domainErrorInOneOperationDoesNotFailTheWholePush() {
        String startOperation = UUID.randomUUID().toString();
        String badNcOperation = UUID.randomUUID().toString();
        String body = """
            {
              "deviceId": "%s",
              "operations": [
                {"operationId": "%s", "entityType": "INSPECTION", "entityId": "%s", "operationType": "UPSERT",
                 "baseVersion": null, "payload": {"status": "IN_PROGRESS", "startedAtDevice": "2026-08-26T10:00:00Z"}},
                {"operationId": "%s", "entityType": "NON_CONFORMITY", "entityId": "%s", "operationType": "UPSERT",
                 "baseVersion": null,
                 "payload": {"inspectionId": "%s", "title": "NC", "description": "x", "severity": "LOW",
                             "snapshotId": "%s"}}
              ]
            }""".formatted(UUID.randomUUID(), startOperation, draftInspection.getId(), badNcOperation,
            UUID.randomUUID(), draftInspection.getId(), UUID.randomUUID());

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(body))
            .hasStatusOk()
            .bodyJson()
            .satisfies(json -> {
                assertThat(json).extractingPath("$.results[0].status").asString().isEqualTo("APPLIED");
                assertThat(json).extractingPath("$.results[1].status").asString().isEqualTo("REJECTED");
                assertThat(json).extractingPath("$.results[1].error.code").asString().isEqualTo("SNAPSHOT_NOT_FOUND");
            });
        assertThat(inspectionRepository.findById(draftInspection.getId()).orElseThrow().getStatus())
            .isEqualTo(InspectionStatus.IN_PROGRESS);
        assertThat(nonConformityRepository.findByInspectionId(draftInspection.getId())).isEmpty();
        assertThat(syncOperationRepository.findById(UUID.fromString(badNcOperation)).orElseThrow().getStatus())
            .isEqualTo(SyncOperationStatus.REJECTED);
        assertThat(syncOperationRepository.findById(UUID.fromString(startOperation)).orElseThrow().getStatus())
            .isEqualTo(SyncOperationStatus.APPLIED);
    }

    @Test
    @DisplayName("RN-070, RN-068 - rejeição de domínio é registrada e o reenvio devolve o mesmo resultado")
    void domainRejectionIsRecordedAndReplayedIdempotently() {
        NonConformity existing = nonConformityRepository.save(NonConformity.builder()
            .id(UUID.randomUUID())
            .inspection(draftInspection)
            .reportedBy(technicianUser)
            .title("Low NC")
            .description("Registered without evidence")
            .severity(NonConformitySeverity.LOW)
            .status(NonConformityStatus.OPEN)
            .build());
        String operationId = UUID.randomUUID().toString();
        // RN-055: escalating to CRITICAL without evidence is a business-rule violation
        String payload = pushPayload(operationId, "NON_CONFORMITY", existing.getId().toString(), "UPSERT", "null",
            """
            {"inspectionId": "%s", "title": "Now critical", "description": "x", "severity": "CRITICAL"}"""
                .formatted(draftInspection.getId()));

        for (int attempt = 0; attempt < 2; attempt++) {
            assertThat(mvc.post().uri("/mobile/sync/push")
                .header("Authorization", bearer(technicianToken))
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
                .hasStatusOk()
                .bodyJson()
                .satisfies(json -> {
                    assertThat(json).extractingPath("$.results[0].status").asString().isEqualTo("REJECTED");
                    assertThat(json).extractingPath("$.results[0].error.code").asString()
                        .isEqualTo("NON_CONFORMITY_CRITICAL_REQUIRES_EVIDENCE");
                });
        }
        assertThat(syncOperationRepository.findById(UUID.fromString(operationId))).isPresent();
        assertThat(nonConformityRepository.findById(existing.getId()).orElseThrow().getTitle()).isEqualTo("Low NC");
    }

    // ---- Persist conformity via sync (BF-003, modelo-de-dados.md §10.8.4) ----

    @Test
    void syncResponseWithConformityIsAppliedAndFieldPersisted() {
        Inspection inProgressInspection = inspectionRepository.save(Inspection.builder()
            .templateVersion(activeTemplateVersion)
            .client(testClient)
            .site(testSite)
            .technician(technicianUser)
            .createdBy(technicianUser)
            .priority(InspectionPriority.MEDIUM)
            .status(InspectionStatus.IN_PROGRESS)
            .scheduledFor(Instant.now().plusSeconds(3600))
            .startedAtServer(Instant.now())
            .build());

        ItemSnapshot snapshot = itemSnapshotRepository.save(ItemSnapshot.builder()
            .inspection(inProgressInspection)
            .sectionTitle("Section 1")
            .sectionOrder(1)
            .itemTitle("Item 1")
            .responseType("BOOLEAN")
            .required(false)
            .itemOrder(1)
            .build());

        String operationId = UUID.randomUUID().toString();
        String payload = pushPayload(operationId, "INSPECTION_RESPONSE", snapshot.getId().toString(), "UPSERT", "null",
            """
            {"inspectionId": "%s", "valueBoolean": true, "conformity": "CONFORMING"}"""
                .formatted(inProgressInspection.getId()));

        assertThat(mvc.post().uri("/mobile/sync/push")
            .header("Authorization", bearer(technicianToken))
            .contentType(MediaType.APPLICATION_JSON)
            .content(payload))
            .hasStatusOk()
            .bodyJson()
            .extractingPath("$.results[0].status").asString().isEqualTo("APPLIED");

        var saved = inspectionResponseRepository
            .findByInspectionIdAndSnapshotId(inProgressInspection.getId(), snapshot.getId())
            .orElseThrow();
        assertThat(saved.getConformity()).hasToString("CONFORMING");
    }

}
