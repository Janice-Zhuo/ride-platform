package edu.nwpu.ride.contract;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RealtimeSseContractTest extends HttpContract {
    @Test void sseRequiresAuthentication() throws Exception {
        status(request("CONTRACT_REALTIME_URL", "GET", "/api/realtime/events", null, null,
                Map.of("Accept", "text/event-stream")), 401);
    }
    @Test void privateActiveTripLookupRequiresServiceAuthentication() throws Exception {
        status(request("CONTRACT_RIDE_URL", "GET",
                "/internal/ride/drivers/" + env("CONTRACT_ACTIVE_DRIVER_ID") + "/active-trips", null, null), 401);
    }
}
