package edu.nwpu.ride.identity;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ModuleController {
    @GetMapping("/api/identity")
    Map<String, String> module() {
        return Map.of("service", "identity-service", "stage", "scaffold");
    }
}
