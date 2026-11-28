package edu.nwpu.ride.fleet;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ModuleController {
    @GetMapping("/api/fleet")
    Map<String, String> module() {
        return Map.of("service", "fleet-service", "stage", "scaffold");
    }
}
