package edu.nwpu.ride.operations;

import static edu.nwpu.ride.operations.CityPricingController.error;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.apache.kafka.clients.consumer.ConsumerRecord;
import org.springframework.http.ResponseEntity;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.web.bind.annotation.*;

@RestController
class AuditController {
    private final CityPricingController auth;
    private final ObjectMapper json;
    private final Map<String, AuditRecord> events = new LinkedHashMap<>();

    AuditController(CityPricingController auth, ObjectMapper json) {
        this.auth = auth;
        this.json = json;
    }

    @KafkaListener(topics = "ops.audit.events.v1", groupId = "${operations.audit-group:operations-audit}",
                   autoStartup = "${platform.kafka.enabled:false}")
    synchronized void consume(ConsumerRecord<String, String> message) throws JsonProcessingException {
        JsonNode event = json.readTree(message.value());
        if (event == null) return;
        String id = event.path("eventId").asText();
        JsonNode data = event.path("data");
        String actor = data.path("actorId").asText();
        String action = data.path("action").asText();
        String type = data.path("targetType").asText();
        String target = data.path("targetId").asText();
        String result = data.path("result").asText();
        if (id.isBlank() || actor.isBlank() || action.isBlank() || type.isBlank() || target.isBlank()
                || !((type + ":" + target).equals(message.key()))
                || !("SUCCESS".equals(result) || "FAILURE".equals(result))) return;
        try {
            Instant time = Instant.parse(data.path("occurredAt").asText());
            events.putIfAbsent(id, new AuditRecord(actor, action, type, target, result, time));
        } catch (DateTimeParseException invalid) {
            // Invalid timestamps do not enter the audit index.
        }
    }

    @GetMapping("/api/operations/admin/audit-logs")
    ResponseEntity<?> list(@RequestHeader(value = "Authorization", required = false) String token,
                           @RequestParam(required = false) String actorId, @RequestParam(required = false) String action,
                           @RequestParam(required = false) String targetType, @RequestParam(required = false) String targetId,
                           @RequestParam(required = false) String from, @RequestParam(required = false) String to,
                           @RequestParam(defaultValue = "") String cursor, @RequestParam(defaultValue = "100") int limit) {
        var denied = auth.requireAdmin(token);
        if (denied != null) return denied;
        if (limit < 1 || limit > 100) return error(400, "INVALID_REQUEST");
        try {
            Instant start = from == null ? Instant.MIN : Instant.parse(from);
            Instant end = to == null ? Instant.MAX : Instant.parse(to);
            if (start.isAfter(end)) return error(400, "INVALID_REQUEST");
            synchronized (this) {
                var rows = events.entrySet().stream()
                        .filter(row -> row.getKey().compareTo(cursor) > 0)
                        .filter(row -> row.getValue().matches(actorId, action, targetType, targetId, start, end))
                        .sorted(Map.Entry.comparingByKey()).limit(limit + 1L).toList();
                var items = rows.stream().limit(limit).map(Map.Entry::getValue).toList();
                return ResponseEntity.ok(rows.size() <= limit ? Map.of("items", items)
                        : Map.of("items", items, "nextCursor", rows.get(limit - 1).getKey()));
            }
        } catch (DateTimeParseException invalid) {
            return error(400, "INVALID_REQUEST");
        }
    }

    record AuditRecord(String actorId, String action, String targetType, String targetId, String result,
                       Instant occurredAt) {
        boolean matches(String actor, String eventAction, String type, String target, Instant from, Instant to) {
            return (actor == null || actor.equals(actorId)) && (eventAction == null || eventAction.equals(action))
                    && (type == null || type.equals(targetType)) && (target == null || target.equals(targetId))
                    && !occurredAt.isBefore(from) && !occurredAt.isAfter(to);
        }
    }
}
