package edu.nwpu.ride.realtime;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.IOException;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
class OrderEventStream {
    private static final int HISTORY_LIMIT = 1024;
    private static final int DEDUP_LIMIT = 8192;
    private final RestClient identity;
    private final ObjectMapper json;
    private final Deque<Event> history = new ArrayDeque<>();
    private final Map<String, Boolean> seen = new LinkedHashMap<>();
    private final List<Subscription> subscriptions = new ArrayList<>();

    OrderEventStream(@Value("${IDENTITY_SERVICE_URI:http://127.0.0.1:8081}") String identityUrl,
                     ObjectMapper json) {
        identity = RestClient.create(identityUrl);
        this.json = json;
    }

    @GetMapping("/api/realtime/events")
    ResponseEntity<SseEmitter> subscribe(@RequestHeader(value = "Authorization", required = false) String token,
                                @RequestHeader(value = "Last-Event-ID", required = false) String cursor) {
        if (token == null || !token.startsWith("Bearer ")) return ResponseEntity.status(401).build();
        JsonNode profile;
        try {
            profile = identity.get().uri("/api/identity/me").header("Authorization", token)
                    .retrieve().body(JsonNode.class);
        } catch (RestClientResponseException failure) {
            return ResponseEntity.status(failure.getStatusCode().value() == 401 ? 401 : 503).build();
        } catch (RestClientException failure) {
            return ResponseEntity.status(503).build();
        }
        if (profile == null) return ResponseEntity.status(503).build();
        String role = profile.path("activeRole").asText();
        String account = profile.path("accountId").asText();
        if (account.isBlank() || !("PASSENGER".equals(role) || "DRIVER".equals(role))) return ResponseEntity.status(403).build();
        return ResponseEntity.ok().contentType(MediaType.TEXT_EVENT_STREAM).body(open(account, cursor));
    }

    private synchronized SseEmitter open(String account, String cursor) {
        SseEmitter emitter = new SseEmitter(25_000L);
        var subscription = new Subscription(account, emitter);
        emitter.onCompletion(() -> remove(subscription));
        emitter.onTimeout(() -> remove(subscription));
        emitter.onError(error -> remove(subscription));
        try {
            emitter.send(SseEmitter.event().comment("connected"));
            if (cursor != null && !cursor.isBlank()) {
                boolean found = false;
                for (Event event : history) {
                    if (!event.recipients().contains(account)) continue;
                    if (found) send(emitter, event);
                    else if (event.cursor().equals(cursor)) found = true;
                }
                if (!found) emitter.send(SseEmitter.event().name("RESYNC_REQUIRED")
                        .data(Map.of("code", "RESYNC_REQUIRED"), MediaType.APPLICATION_JSON));
            }
            subscriptions.add(subscription);
        } catch (IOException | IllegalStateException failure) {
            emitter.completeWithError(failure);
        }
        return emitter;
    }

    private synchronized void remove(Subscription subscription) {
        subscriptions.remove(subscription);
    }

    @KafkaListener(topics = "ride.order.events.v1", groupId = "${realtime.order-event-group:realtime-orders}",
                   autoStartup = "${platform.kafka.enabled:false}")
    synchronized void receive(ConsumerRecord<String, String> message) throws JsonProcessingException {
        JsonNode envelope = json.readTree(message.value());
        if (envelope == null || !(envelope.path("data") instanceof ObjectNode data)) return;
        String id = envelope.path("eventId").asText();
        String type = envelope.path("eventType").asText();
        if (id.isBlank() || !type.matches("[A-Z][A-Z0-9_]{0,79}") || seen.containsKey(id)
                || message.key() == null || !message.key().equals(data.path("orderId").asText())) return;
        List<String> recipients = new ArrayList<>();
        data.path("recipientAccountIds").forEach(value -> {
            if (value.isTextual() && !value.asText().isBlank()) recipients.add(value.asText());
        });
        if (recipients.isEmpty()) return;
        ObjectNode payload = data.deepCopy();
        payload.remove("recipientAccountIds");
        var event = new Event(UUID.randomUUID().toString(), type, List.copyOf(recipients), payload);
        seen.put(id, true);
        if (seen.size() > DEDUP_LIMIT) seen.remove(seen.keySet().iterator().next());
        history.addLast(event);
        if (history.size() > HISTORY_LIMIT) history.removeFirst();
        for (Subscription subscription : List.copyOf(subscriptions)) {
            if (!event.recipients().contains(subscription.account())) continue;
            try {
                send(subscription.emitter(), event);
            } catch (IOException | IllegalStateException failure) {
                remove(subscription);
                subscription.emitter().completeWithError(failure);
            }
        }
    }

    private static void send(SseEmitter emitter, Event event) throws IOException {
        emitter.send(SseEmitter.event().id(event.cursor()).name(event.type())
                .data(event.payload(), MediaType.APPLICATION_JSON));
    }

    private record Subscription(String account, SseEmitter emitter) {}
    private record Event(String cursor, String type, List<String> recipients, ObjectNode payload) {}
}
