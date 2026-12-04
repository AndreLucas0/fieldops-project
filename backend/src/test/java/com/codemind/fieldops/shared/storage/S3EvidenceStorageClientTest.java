package com.codemind.fieldops.shared.storage;

import java.net.URI;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class S3EvidenceStorageClientTest {

    @Test
    void localTemporaryUrlUsesPathStyleOnTheConfiguredEndpoint() {
        var properties = new EvidenceStorageProperties();
        properties.setEndpoint("http://localhost:9000");
        properties.setRegion("us-east-1");
        properties.setBucket("fieldops-evidence");
        properties.setAccessKey("fieldops");
        properties.setSecretKey("fieldops123");

        URI url = URI.create(new S3EvidenceStorageClient(properties).generateTemporaryUrl("evidence/a/b.jpg"));

        // Virtual-host (fieldops-evidence.localhost) não resolve fora do navegador: app e scripts recebem
        // um endereço inalcançável. O armazenamento local exige o bucket no caminho.
        assertThat(url.getHost()).isEqualTo("localhost");
        assertThat(url.getPort()).isEqualTo(9000);
        assertThat(url.getPath()).isEqualTo("/fieldops-evidence/evidence/a/b.jpg");
    }
}
