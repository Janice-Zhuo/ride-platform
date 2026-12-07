package edu.nwpu.ride.fleet;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.kafka.annotation.KafkaListener;
import org.springframework.kafka.core.KafkaTemplate;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;

@RestController
class FleetVehicleController {
    private final RestClient identity;
    private final KafkaTemplate<String, String> kafka;
    private final ObjectMapper json;
    private final boolean kafkaEnabled;
    private final Map<String, Occupancy> occupancy = new LinkedHashMap<>();
    private final String serviceToken;
    private final String defaultCity;
    private final Map<String, Application> applications = new LinkedHashMap<>();
    private final Map<String, Instant> onlineSince = new LinkedHashMap<>();
    private final Map<String, Position> positions = new LinkedHashMap<>();
    private final Map<String, Vehicle> vehicles = new LinkedHashMap<>();
    private final Map<String, String> bindings = new LinkedHashMap<>();

    FleetVehicleController(@Value("${IDENTITY_SERVICE_URI:http://127.0.0.1:8081}") String identityUrl,
                           @Value("${fleet.service-token:}") String serviceToken,
                           @Value("${fleet.default-city:610100}") String defaultCity,
                           @Value("${platform.kafka.enabled:false}") boolean kafkaEnabled,
                           KafkaTemplate<String, String> kafka, ObjectMapper json) {
        this.kafka = kafka;
        this.json = json;
        this.kafkaEnabled = kafkaEnabled;
        this.serviceToken = serviceToken;
        this.defaultCity = defaultCity;
        identity = RestClient.create(identityUrl);
    }

    @GetMapping("/api/fleet/admin/vehicles")
    ResponseEntity<?> list(@RequestHeader(value = "Authorization", required = false) String auth,
                           @RequestParam(defaultValue = "false") boolean unboundOnly,
                           @RequestParam(required = false) String plateNo,
                           @RequestParam(defaultValue = "100") int limit,
                           @RequestParam(defaultValue = "") String cursor) {
        var denied = authorize(auth);
        if (denied != null) return denied;
        if (limit < 1 || limit > 100) return error(400, "INVALID_REQUEST");
        String plateFilter = plateNo == null ? null : normalizePlate(plateNo);
        synchronized (vehicles) {
            var rows = vehicles.entrySet().stream()
                    .filter(row -> row.getKey().compareTo(cursor) > 0)
                    .filter(row -> !unboundOnly || !bindings.containsKey(row.getKey()))
                    .filter(row -> plateFilter == null || row.getValue().plateNo().equals(plateFilter))
                    .sorted(Map.Entry.comparingByKey())
                    .limit(limit + 1L)
                    .map(row -> view(row.getKey(), row.getValue())).toList();
            if (rows.size() <= limit) return ResponseEntity.ok(Map.of("items", rows));
            return ResponseEntity.ok(Map.of("items", rows.subList(0, limit),
                    "nextCursor", rows.get(limit - 1).get("vehicleId")));
        }
    }

    @PostMapping("/api/fleet/admin/vehicles")
    ResponseEntity<?> create(@RequestHeader(value = "Authorization", required = false) String auth,
                             @RequestBody Vehicle input) {
        return save(auth, UUID.randomUUID().toString(), input, true);
    }

    @PutMapping("/api/fleet/admin/vehicles/{id}")
    ResponseEntity<?> update(@RequestHeader(value = "Authorization", required = false) String auth,
                             @PathVariable String id, @RequestBody Vehicle input) {
        return save(auth, id, input, false);
    }

    private ResponseEntity<?> save(String auth, String id, Vehicle input, boolean create) {
        var denied = authorize(auth);
        if (denied != null) return denied;
        if (!present(input.plateNo()) || input.plateNo().length() > 16 || !present(input.vehicleType())
                || input.seatCount() == null || input.seatCount() < 1 || input.enabled() == null) {
            return error(400, "INVALID_REQUEST");
        }
        String plate = normalizePlate(input.plateNo());
        synchronized (vehicles) {
            if (!create && !vehicles.containsKey(id)) return error(404, "VEHICLE_NOT_FOUND");
            if (vehicles.entrySet().stream().anyMatch(row -> !row.getKey().equals(id)
                    && row.getValue().plateNo().equals(plate))) return error(409, "PLATE_EXISTS");
            var vehicle = new Vehicle(plate, input.vehicleType(), input.seatCount(), input.enabled());
            vehicles.put(id, vehicle);
            if (!vehicle.enabled()) {
                String driver = bindings.get(id);
                if (driver != null) clearAvailability(driver);
            }
            return ResponseEntity.status(create ? 201 : 200).body(view(id, vehicle));
        }
    }

    @PutMapping("/dev-api/driver-car/bind")
    ResponseEntity<?> bind(@RequestHeader(value = "Authorization", required = false) String auth,
                           @RequestBody Binding input) {
        var denied = authorize(auth);
        if (denied != null) return denied;
        if (!input.valid()) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            var vehicle = vehicles.get(input.vehicleId());
            if (vehicle == null) return error(404, "VEHICLE_NOT_FOUND");
            if (!vehicle.enabled()) return error(409, "VEHICLE_DISABLED");
            String driver = bindings.get(input.vehicleId());
            if (input.driverId().equals(driver)) return ResponseEntity.ok(input);
            if (driver != null) return error(409, "VEHICLE_ALREADY_BOUND");
            if (bindings.containsValue(input.driverId())) return error(409, "DRIVER_ALREADY_BOUND");
            bindings.put(input.vehicleId(), input.driverId());
            return ResponseEntity.ok(input);
        }
    }

    @PutMapping("/dev-api/driver-car/unbind")
    ResponseEntity<?> unbind(@RequestHeader(value = "Authorization", required = false) String auth,
                             @RequestBody Binding input) {
        var denied = authorize(auth);
        if (denied != null) return denied;
        if (!input.valid()) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            String driver = bindings.get(input.vehicleId());
            if (driver == null) return error(404, "BINDING_NOT_FOUND");
            if (!driver.equals(input.driverId())) return error(409, "VEHICLE_BINDING_MISMATCH");
            bindings.remove(input.vehicleId());
            clearAvailability(input.driverId());
            return ResponseEntity.noContent().build();
        }
    }

    @PostMapping("/api/fleet/drivers/applications")
    ResponseEntity<?> submit(@RequestHeader(value = "Authorization", required = false) String auth,
                             @RequestBody Map<String, String> input) {
        Actor driver = actor(auth, "DRIVER");
        if (driver.status() != 200) return driver.denied();
        for (String field : java.util.List.of("realName", "licenseNumber", "licenseImageUrl", "identityImageUrl")) {
            if (!present(input.get(field))) return error(400, "INVALID_REQUEST");
        }
        synchronized (vehicles) {
            Application prior = applications.get(driver.id());
            if (prior != null && !"REJECTED".equals(prior.status())) {
                return error(409, "PENDING".equals(prior.status()) ? "APPLICATION_PENDING" : "APPLICATION_APPROVED");
            }
            var application = new Application(UUID.randomUUID().toString(), driver.id(), input.get("realName"),
                    input.get("licenseNumber"), input.get("licenseImageUrl"), input.get("identityImageUrl"),
                    "PENDING", null, defaultCity, Instant.now());
            applications.put(driver.id(), application);
            return ResponseEntity.status(201).body(application.view());
        }
    }

    @GetMapping("/api/fleet/drivers/me/application")
    ResponseEntity<?> ownApplication(@RequestHeader(value = "Authorization", required = false) String auth) {
        Actor driver = actor(auth, "DRIVER");
        if (driver.status() != 200) return driver.denied();
        synchronized (vehicles) {
            Application application = applications.get(driver.id());
            return application == null ? error(404, "APPLICATION_NOT_FOUND") : ResponseEntity.ok(application.view());
        }
    }

    @GetMapping("/api/fleet/admin/drivers")
    ResponseEntity<?> applications(@RequestHeader(value = "Authorization", required = false) String auth,
                                   @RequestParam(required = false) String status,
                                   @RequestParam(defaultValue = "100") int limit,
                                   @RequestParam(defaultValue = "") String cursor) {
        var denied = authorize(auth);
        if (denied != null) return denied;
        if (limit < 1 || limit > 100) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            var rows = applications.values().stream()
                    .filter(row -> status == null || row.status().equals(status))
                    .filter(row -> row.driverId().compareTo(cursor) > 0)
                    .sorted(Comparator.comparing(Application::driverId)).limit(limit + 1L)
                    .map(Application::view).toList();
            if (rows.size() <= limit) return ResponseEntity.ok(Map.of("items", rows));
            return ResponseEntity.ok(Map.of("items", rows.subList(0, limit),
                    "nextCursor", rows.get(limit - 1).get("driverId")));
        }
    }

    @PutMapping("/api/fleet/admin/drivers/{driverId}/audit")
    ResponseEntity<?> audit(@RequestHeader(value = "Authorization", required = false) String auth,
                            @PathVariable String driverId, @RequestBody Map<String, String> input) {
        Actor admin = actor(auth, "ADMIN");
        if (admin.status() != 200) return admin.denied();
        String decision = input.get("decision");
        String reason = input.get("reason");
        if ((!"APPROVED".equals(decision) && !"REJECTED".equals(decision))
                || ("REJECTED".equals(decision) && !present(reason)) || !present(input.get("applicationId"))) {
            return error(400, "INVALID_REQUEST");
        }
        synchronized (vehicles) {
            Application prior = applications.get(driverId);
            if (prior == null || !prior.applicationId().equals(input.get("applicationId"))
                    || !"PENDING".equals(prior.status())) return error(409, "APPLICATION_NOT_PENDING");
            var updated = new Application(prior.applicationId(), driverId, prior.realName(), prior.licenseNumber(),
                    prior.licenseImageUrl(), prior.identityImageUrl(), decision, reason, prior.cityId(), prior.submittedAt());
            if (kafkaEnabled && !publishReview(admin.id(), driverId, prior.applicationId())) return error(503, "AUDIT_UNAVAILABLE");
            applications.put(driverId, updated);
            return ResponseEntity.ok(updated.view());
        }
    }

    @PutMapping("/api/fleet/drivers/me/availability")
    ResponseEntity<?> setAvailability(@RequestHeader(value = "Authorization", required = false) String auth,
                                      @RequestBody JsonNode input) {
        Actor driver = actor(auth, "DRIVER");
        if (driver.status() != 200) return driver.denied();
        if (!input.path("online").isBoolean()) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            if (input.path("online").asBoolean()) {
                if (!eligible(driver.id())) return error(409, "DRIVER_NOT_ELIGIBLE");
                onlineSince.putIfAbsent(driver.id(), Instant.now());
            } else {
                clearAvailability(driver.id());
            }
            return availability(driver.id());
        }
    }

    @GetMapping("/api/fleet/drivers/me/availability")
    ResponseEntity<?> getAvailability(@RequestHeader(value = "Authorization", required = false) String auth) {
        Actor driver = actor(auth, "DRIVER");
        if (driver.status() != 200) return driver.denied();
        synchronized (vehicles) {
            return availability(driver.id());
        }
    }

    @PutMapping("/api/fleet/drivers/me/location")
    ResponseEntity<?> updateLocation(@RequestHeader(value = "Authorization", required = false) String auth,
                                     @RequestBody JsonNode input) {
        Actor driver = actor(auth, "DRIVER");
        if (driver.status() != 200) return driver.denied();
        Point point = Point.parse(input.path("point"));
        Instant recordedAt;
        try {
            recordedAt = Instant.parse(input.path("recordedAt").asText());
        } catch (java.time.format.DateTimeParseException invalid) {
            return error(400, "INVALID_REQUEST");
        }
        if (point == null || recordedAt.isAfter(Instant.now().plusSeconds(30))) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            if (!onlineSince.containsKey(driver.id()) || !eligible(driver.id())) return error(409, "DRIVER_OFFLINE");
            Position prior = positions.get(driver.id());
            if (prior == null || recordedAt.isAfter(prior.recordedAt())) {
                positions.put(driver.id(), new Position(point, recordedAt));
            }
            return ResponseEntity.noContent().build();
        }
    }

    @PostMapping("/internal/fleet/dispatch-candidates/search")
    ResponseEntity<?> search(@RequestHeader(value = "Authorization", required = false) String auth,
                             @RequestBody JsonNode input) {
        if (auth == null) return error(401, "UNAUTHENTICATED");
        if (serviceToken.isBlank() || !MessageDigest.isEqual(("Bearer " + serviceToken).getBytes(StandardCharsets.UTF_8),
                auth.getBytes(StandardCharsets.UTF_8))) return error(403, "FORBIDDEN");
        Point pickup = Point.parse(input.path("pickup"));
        JsonNode city = input.path("cityId");
        JsonNode radius = input.path("radiusMeters");
        JsonNode limit = input.path("limit");
        if (!city.isTextual() || city.asText().isBlank() || pickup == null || !positiveInt(radius)
                || !positiveInt(limit)) return error(400, "INVALID_REQUEST");
        synchronized (vehicles) {
            var result = bindings.entrySet().stream()
                    .filter(row -> onlineSince.containsKey(row.getValue()) && eligible(row.getValue()))
                    .filter(row -> city.asText().equals(applications.get(row.getValue()).cityId()))
                    .filter(row -> positions.containsKey(row.getValue()))
                    .filter(row -> !occupancy.getOrDefault(row.getValue(), new Occupancy(false, 0)).busy())
                    .map(row -> new Candidate(row.getValue(), row.getKey(),
                            pickup.distanceTo(positions.get(row.getValue()).point())))
                    .filter(row -> row.distanceMeters() <= radius.asInt())
                    .sorted(Comparator.comparingDouble(Candidate::distanceMeters).thenComparing(Candidate::driverId))
                    .limit(limit.asInt()).toList();
            return ResponseEntity.ok(Map.of("candidates", result));
        }
    }

    @KafkaListener(topics = "ride.driver-occupancy.v1", groupId = "${fleet.occupancy-group:fleet-occupancy}",
                   autoStartup = "${platform.kafka.enabled:false}")
    void updateOccupancy(org.apache.kafka.clients.consumer.ConsumerRecord<String, String> record)
            throws com.fasterxml.jackson.core.JsonProcessingException {
        JsonNode event = json.readTree(record.value());
        if (event == null || !"DRIVER_OCCUPANCY_CHANGED".equals(event.path("eventType").asText())) return;
        JsonNode data = event.path("data");
        String driverId = data.path("driverId").asText();
        JsonNode versionNode = data.path("occupancyVersion");
        if (driverId.isBlank() || !driverId.equals(record.key()) || !data.path("busy").isBoolean()
                || !versionNode.isIntegralNumber() || !versionNode.canConvertToLong() || versionNode.asLong() < 0) return;
        long version = versionNode.asLong();
        synchronized (vehicles) {
            Occupancy prior = occupancy.get(driverId);
            if (prior == null || version > prior.version()) {
                occupancy.put(driverId, new Occupancy(data.path("busy").asBoolean(), version));
            }
        }
    }

    private boolean publishReview(String admin, String driver, String applicationId) {
        String occurredAt = Instant.now().toString();
        try {
            String value = json.writeValueAsString(Map.of(
                    "eventId", "driver-review:" + applicationId, "eventType", "DRIVER_REVIEWED",
                    "version", 1, "occurredAt", occurredAt,
                    "data", Map.of("actorId", admin, "action", "DRIVER_REVIEW", "targetType", "DRIVER",
                            "targetId", driver, "result", "SUCCESS", "occurredAt", occurredAt)));
            kafka.send("ops.audit.events.v1", "DRIVER:" + driver, value).get(12, java.util.concurrent.TimeUnit.SECONDS);
            return true;
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
            return false;
        } catch (java.io.IOException | java.util.concurrent.ExecutionException
                 | java.util.concurrent.TimeoutException | org.springframework.kafka.KafkaException failure) {
            return false;
        }
    }

    private record Occupancy(boolean busy, long version) {}

    private static boolean positiveInt(JsonNode node) {
        return node.isIntegralNumber() && node.canConvertToInt() && node.asInt() > 0;
    }

    private void clearAvailability(String driverId) {
        onlineSince.remove(driverId);
        positions.remove(driverId);
    }

    private ResponseEntity<?> availability(String driverId) {
        boolean allowed = eligible(driverId);
        var result = new LinkedHashMap<String, Object>();
        result.put("eligible", allowed);
        result.put("online", allowed && onlineSince.containsKey(driverId));
        result.put("updatedAt", onlineSince.getOrDefault(driverId, Instant.now()));
        if (!allowed) result.put("reasonCode", "DRIVER_NOT_ELIGIBLE");
        return ResponseEntity.ok(result);
    }

    private boolean eligible(String driverId) {
        Application application = applications.get(driverId);
        return application != null && "APPROVED".equals(application.status()) && bindings.entrySet().stream()
                .anyMatch(row -> driverId.equals(row.getValue()) && vehicles.get(row.getKey()).enabled());
    }

    private ResponseEntity<?> authorize(String auth) {
        Actor actor = actor(auth, "ADMIN");
        return actor.status() == 200 ? null : actor.denied();
    }

    private Actor actor(String auth, String role) {
        if (auth == null || !auth.startsWith("Bearer ")) return new Actor(401, "UNAUTHENTICATED", "");
        try {
            var profile = identity.get().uri("/api/identity/me").header("Authorization", auth)
                    .retrieve().body(JsonNode.class);
            if (profile == null) return new Actor(503, "IDENTITY_UNAVAILABLE", "");
            String account = profile.path("accountId").asText();
            if (!role.equals(profile.path("activeRole").asText()) || account.isBlank()) {
                return new Actor(403, "FORBIDDEN", "");
            }
            return new Actor(200, "", account);
        } catch (RestClientResponseException failure) {
            if (failure.getStatusCode().value() == 401) return new Actor(401, "UNAUTHENTICATED", "");
            return new Actor(503, "IDENTITY_UNAVAILABLE", "");
        } catch (RestClientException failure) {
            return new Actor(503, "IDENTITY_UNAVAILABLE", "");
        }
    }

    private record Actor(int status, String code, String id) {
        ResponseEntity<?> denied() { return error(status, code); }
    }

    private record Application(String applicationId, String driverId, String realName, String licenseNumber,
                               String licenseImageUrl, String identityImageUrl, String status, String reason,
                               String cityId, Instant submittedAt) {
        Map<String, Object> view() {
            var view = new LinkedHashMap<String, Object>();
            view.put("applicationId", applicationId);
            view.put("driverId", driverId);
            view.put("realName", realName);
            view.put("status", status);
            view.put("submittedAt", submittedAt);
            if (reason != null) view.put("reason", reason);
            return view;
        }
    }

    private record Position(Point point, Instant recordedAt) {}
    private record Candidate(String driverId, String vehicleId, double distanceMeters) {}
    private record Point(double latitude, double longitude) {
        static Point parse(JsonNode input) {
            JsonNode latitude = input.path("latitude");
            JsonNode longitude = input.path("longitude");
            if (!latitude.isNumber() || !longitude.isNumber()) return null;
            double lat = latitude.asDouble(), lon = longitude.asDouble();
            return Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? new Point(lat, lon) : null;
        }

        double distanceTo(Point other) {
            double lat = Math.toRadians(other.latitude - latitude);
            double lon = Math.toRadians(other.longitude - longitude);
            double a = Math.pow(Math.sin(lat / 2), 2) + Math.cos(Math.toRadians(latitude))
                    * Math.cos(Math.toRadians(other.latitude)) * Math.pow(Math.sin(lon / 2), 2);
            return 12_742_000 * Math.asin(Math.min(1, Math.sqrt(a)));
        }
    }

    private Map<String, Object> view(String id, Vehicle vehicle) {
        var result = new LinkedHashMap<String, Object>();
        result.put("vehicleId", id);
        result.put("plateNo", vehicle.plateNo());
        result.put("vehicleType", vehicle.vehicleType());
        result.put("seatCount", vehicle.seatCount());
        result.put("enabled", vehicle.enabled());
        result.put("driverId", bindings.get(id));
        return result;
    }

    private static String normalizePlate(String plate) {
        return plate.strip().toUpperCase(Locale.ROOT);
    }

    private static boolean present(String value) {
        return value != null && !value.isBlank();
    }

    private static ResponseEntity<?> error(int status, String code) {
        return ResponseEntity.status(status).body(Map.of("code", code));
    }

    record Vehicle(String plateNo, String vehicleType, Integer seatCount, Boolean enabled) {}
    record Binding(String driverId, String vehicleId) {
        boolean valid() {
            return present(driverId) && present(vehicleId);
        }
    }
}
