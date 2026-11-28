package edu.nwpu.ride.realtime;

import java.util.Map;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
class ModuleController {
    @GetMapping("/api/realtime")
    Map<String, String> module() {
        return Map.of("service", "realtime-service", "stage", "scaffold");
    }
}
