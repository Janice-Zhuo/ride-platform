package edu.nwpu.ride.operations;

import static edu.nwpu.ride.operations.CityPricingController.error;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import java.util.function.Predicate;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/operations")
class GuideController {
    private final CityPricingController auth;
    private final Map<String, Guide> guides = new LinkedHashMap<>();

    GuideController(CityPricingController auth) {
        this.auth = auth;
    }

    @PostMapping("/admin/guides")
    synchronized ResponseEntity<?> create(@RequestHeader(value = "Authorization", required = false) String token,
                                          @RequestBody GuideInput input) {
        var denied = auth.requireAdmin(token);
        if (denied != null) return denied;
        if (!input.valid()) return error(400, "INVALID_REQUEST");
        String id = UUID.randomUUID().toString();
        var guide = new Guide(id, input.cityId(), input.title(), input.bodyMarkdown(), "DRAFT");
        guides.put(id, guide);
        return ResponseEntity.status(201).body(guide);
    }

    @PutMapping("/admin/guides/{id}")
    synchronized ResponseEntity<?> edit(@RequestHeader(value = "Authorization", required = false) String token,
                                        @PathVariable String id, @RequestBody GuideInput input) {
        var denied = auth.requireAdmin(token);
        if (denied != null) return denied;
        if (!input.valid()) return error(400, "INVALID_REQUEST");
        var prior = guides.get(id);
        if (prior == null) return error(404, "GUIDE_NOT_FOUND");
        if ("PUBLISHED".equals(prior.status())) return error(409, "GUIDE_PUBLISHED");
        var guide = new Guide(id, input.cityId(), input.title(), input.bodyMarkdown(), prior.status());
        guides.put(id, guide);
        return ResponseEntity.ok(guide);
    }

    @PutMapping("/admin/guides/{id}/status")
    synchronized ResponseEntity<?> status(@RequestHeader(value = "Authorization", required = false) String token,
                                          @PathVariable String id, @RequestBody Map<String, String> input) {
        var denied = auth.requireAdmin(token);
        if (denied != null) return denied;
        String status = input.get("status");
        if (!"PUBLISHED".equals(status) && !"OFFLINE".equals(status)) return error(400, "INVALID_REQUEST");
        var prior = guides.get(id);
        if (prior == null) return error(404, "GUIDE_NOT_FOUND");
        var guide = new Guide(id, prior.cityId(), prior.title(), prior.bodyMarkdown(), status);
        guides.put(id, guide);
        return ResponseEntity.ok(guide);
    }

    @GetMapping("/admin/guides")
    synchronized ResponseEntity<?> adminList(@RequestHeader(value = "Authorization", required = false) String token,
                                             @RequestParam(required = false) String cityId,
                                             @RequestParam(required = false) String status,
                                             @RequestParam(defaultValue = "100") int limit,
                                             @RequestParam(defaultValue = "") String cursor) {
        var denied = auth.requireAdmin(token);
        if (denied != null) return denied;
        return page(g -> (cityId == null || cityId.equals(g.cityId()))
                && (status == null || status.equals(g.status())), limit, cursor);
    }

    @GetMapping("/guides")
    synchronized ResponseEntity<?> publicList(@RequestHeader(value = "Authorization", required = false) String token,
                                              @RequestParam(required = false) String cityId,
                                              @RequestParam(defaultValue = "100") int limit,
                                              @RequestParam(defaultValue = "") String cursor) {
        var denied = requirePassenger(token);
        if (denied != null) return denied;
        return page(g -> g.visibleTo(cityId), limit, cursor);
    }

    @GetMapping("/guides/{id}")
    synchronized ResponseEntity<?> detail(@RequestHeader(value = "Authorization", required = false) String token,
                                          @PathVariable String id, @RequestParam(required = false) String cityId) {
        var denied = requirePassenger(token);
        if (denied != null) return denied;
        var guide = guides.get(id);
        return guide != null && guide.visibleTo(cityId)
                ? ResponseEntity.ok(guide) : error(404, "GUIDE_NOT_FOUND");
    }

    private ResponseEntity<?> requirePassenger(String token) {
        var caller = auth.caller(token);
        if (caller.status() != 200) return error(caller.status(), caller.code());
        return "PASSENGER".equals(caller.role()) ? null : error(403, "FORBIDDEN");
    }

    private ResponseEntity<?> page(Predicate<Guide> filter, int limit, String cursor) {
        if (limit < 1 || limit > 100) return error(400, "INVALID_REQUEST");
        var rows = guides.values().stream().filter(filter).filter(guide -> guide.guideId().compareTo(cursor) > 0)
                .sorted(java.util.Comparator.comparing(Guide::guideId)).limit(limit + 1L).toList();
        if (rows.size() <= limit) return ResponseEntity.ok(Map.of("items", rows));
        return ResponseEntity.ok(Map.of("items", rows.subList(0, limit),
                "nextCursor", rows.get(limit - 1).guideId()));
    }

    record GuideInput(String cityId, String title, String bodyMarkdown) {
        boolean valid() {
            return (cityId == null || !cityId.isBlank()) && title != null && !title.isBlank()
                    && bodyMarkdown != null && !bodyMarkdown.isBlank();
        }
    }

    record Guide(String guideId, String cityId, String title, String bodyMarkdown, String status) {
        boolean visibleTo(String city) {
            return "PUBLISHED".equals(status) && (cityId == null || cityId.equals(city));
        }
    }
}
