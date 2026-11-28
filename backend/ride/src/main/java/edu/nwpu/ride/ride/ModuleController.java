package edu.nwpu.ride.ride;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ModuleController {
    @GetMapping("/api/ride")
    Map<String, String> module() {
        return Map.of("service", "ride-service", "stage", "scaffold");
    }
}
