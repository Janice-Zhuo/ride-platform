package edu.nwpu.ride.contract;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Assertions;

abstract class HttpContract {
    private static final Duration TIMEOUT = Duration.ofSeconds(8);
    private static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(TIMEOUT).build();
    private static final ObjectMapper JSON = new ObjectMapper();

    static String env(String name) {
        String value = System.getenv(name);
        Assertions.assertTrue(value != null && !value.isBlank(), () -> "缺少测试配置 " + name);
        return value;
    }

    static HttpResponse<String> request(String base, String method, String path, String token,
            Object body, Map<String, String> headers) throws Exception {
        var publisher = body == null ? HttpRequest.BodyPublishers.noBody()
                : HttpRequest.BodyPublishers.ofString(JSON.writeValueAsString(body));
        var request = HttpRequest.newBuilder(URI.create(env(base)).resolve(path)).timeout(TIMEOUT)
                .method(method, publisher);
        if (token != null) request.header("Authorization", "Bearer " + env(token));
        if (body != null) request.header("Content-Type", "application/json");
        headers.forEach(request::header);
        return HTTP.send(request.build(), HttpResponse.BodyHandlers.ofString());
    }

    static HttpResponse<String> request(String base, String method, String path, String token, Object body)
            throws Exception {
        return request(base, method, path, token, body, Map.of());
    }

    static JsonNode json(HttpResponse<String> response, int status) throws Exception {
        status(response, status);
        String type = response.headers().firstValue("Content-Type").orElse("");
        Assertions.assertTrue(type.matches("(?i)^application/json(?:\\s*;.*)?$"), () -> "Content-Type: " + type);
        JsonNode body = JSON.readTree(response.body());
        Assertions.assertNotNull(body, "响应必须包含 JSON");
        return body;
    }

    static void status(HttpResponse<?> response, int expected) {
        Assertions.assertEquals(expected, response.statusCode(), response.uri()::toString);
    }

    static void error(HttpResponse<String> response, int status, String code) throws Exception {
        text(json(response, status), "/code", code);
    }

    static void text(JsonNode body, String field, String expected) {
        Assertions.assertEquals(expected, body.at(field).textValue(), field);
    }

    static JsonNode array(JsonNode body, String field) {
        JsonNode value = body.at(field);
        Assertions.assertTrue(value.isArray(), field + " 必须为数组");
        return value;
    }
}
