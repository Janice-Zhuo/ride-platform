package edu.nwpu.ride.operations;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ModuleController {
    @GetMapping("/api/operations")
    Map<String, String> module() {
        return Map.of("service", "operations-service", "stage", "scaffold");
    }
}
