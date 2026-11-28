package edu.nwpu.ride.fleet.contract;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import org.junit.jupiter.api.Assertions;

final class FleetContractHttp {
    private static final Duration TIMEOUT = Duration.ofSeconds(5);
    private final ObjectMapper json = new ObjectMapper();
    private final HttpClient client = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private final URI baseUri;

    FleetContractHttp(String urlVariable) {
        baseUri = URI.create(requiredEnv(urlVariable));
    }

    static String requiredEnv(String name) {
        String value = System.getenv(name);
        Assertions.assertTrue(value != null && !value.isBlank(), () -> "缺少测试环境变量 " + name);
        return value;
    }

    HttpResponse<String> send(String method, String path, Object body, String token)
            throws IOException, InterruptedException {
        HttpRequest.Builder request = HttpRequest.newBuilder(baseUri.resolve(path))
                .timeout(TIMEOUT)
                .header("Content-Type", "application/json")
                .header("Accept", "application/json")
                .method(method, HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        if (token != null) {
            request.header("Authorization", "Bearer " + token);
        }
        return client.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    JsonNode expectJson(HttpResponse<String> response, int status) throws IOException {
        Assertions.assertEquals(status, response.statusCode(), () -> "HTTP " + response.uri());
        String type = response.headers().firstValue("Content-Type").orElse("");
        Assertions.assertTrue(type.matches("(?i)^application/json(?:\\s*;.*)?$"), () -> "Content-Type: " + type);
        return json.readTree(response.body());
    }

    void expectError(HttpResponse<String> response, int status, String code) throws IOException {
        Assertions.assertEquals(code, expectJson(response, status).path("code").textValue());
    }
}
