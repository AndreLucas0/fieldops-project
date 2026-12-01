package com.codemind.fieldops.inspection.dto;

import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class CancelInspectionRequestTest {

    @Test
    void requiresReasonWithTenToFiveHundredMeaningfulCharacters() {
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            var validator = factory.getValidator();

            // RN-029: justificativa obrigatória; mínimo de 10 caracteres sem contar espaços nas pontas,
            // o mesmo critério da interface web (inspection-cancel-dialog.component.ts).
            for (String invalid : new String[] {null, "", " \t\n", "a".repeat(9),
                "   " + "a".repeat(9) + "   ", "a".repeat(501)}) {
                assertThat(validator.validate(new CancelInspectionRequest(invalid)))
                    .extracting(violation -> violation.getPropertyPath().toString())
                    .containsExactly("reason");
            }

            assertThat(validator.validate(new CancelInspectionRequest("a".repeat(10)))).isEmpty();
            assertThat(validator.validate(new CancelInspectionRequest(" Cliente desistiu\n"))).isEmpty();
            assertThat(validator.validate(new CancelInspectionRequest("a".repeat(500)))).isEmpty();
        }
    }
}
