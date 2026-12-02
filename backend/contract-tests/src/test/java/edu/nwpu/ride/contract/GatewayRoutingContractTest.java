package edu.nwpu.ride.contract;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class GatewayRoutingContractTest extends HttpContract {
    @Test void routesFleetProbe() throws Exception {
        text(json(request("CONTRACT_GATEWAY_URL", "GET", "/api/fleet", null, null), 200),
                "/service", "fleet-service");
    }
    @Test void doesNotRouteInternalFleetEndpoint() throws Exception {
        status(request("CONTRACT_GATEWAY_URL", "POST", "/internal/fleet/dispatch-candidates/search", null, Map.of()), 404);
    }
}
