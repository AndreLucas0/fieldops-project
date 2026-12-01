package com.codemind.fieldops.inspection.dto;

import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

/**
 * RN-029: justificativa obrigatória com 10 a 500 caracteres. O mínimo ignora espaços
 * nas pontas, como a interface web ({@code inspection-cancel-dialog.component.ts}).
 */
public record CancelInspectionRequest(
    @NotNull
    @Size(max = 500)
    @Pattern(regexp = "\\s*\\S[\\s\\S]{8,}\\S\\s*",
        message = "deve ter pelo menos 10 caracteres, sem contar espaços nas pontas")
    String reason) {
}
