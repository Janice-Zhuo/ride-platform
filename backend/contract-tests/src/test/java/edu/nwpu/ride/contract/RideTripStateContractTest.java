package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertEquals;

import java.time.Instant;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideTripStateContractTest extends HttpContract {
    private String order() {
        return "/api/ride/orders/" + env("CONTRACT_PASSENGER_ORDER_ID");
    }
    @Test void ownerCanReadOrderWithStatus() throws Exception {
        var result = json(request("CONTRACT_RIDE_URL", "GET", order(), "CONTRACT_PASSENGER_TOKEN", null), 200);
        text(result, "/orderId", env("CONTRACT_PASSENGER_ORDER_ID"));
        assertTrue(result.path("status").isTextual());
    }
    @Test void anotherPassengerCannotReadOrder() throws Exception {
        status(request("CONTRACT_RIDE_URL", "GET", order(), "CONTRACT_OTHER_PASSENGER_TOKEN", null), 403);
    }

    @Test
    void refusingDropOffBeforePickupLeavesTripStopsUnchanged() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_DRIVER_TOKEN";
        String tripPath = "/api/ride/trips/" + env("CONTRACT_UNSTARTED_TRIP_ID");
        int sequence = Integer.parseInt(env("CONTRACT_UNSTARTED_DROPOFF_SEQUENCE"));
        var before = json(request(base, "GET", tripPath, token, null), 200);
        var stops = array(before, "/stops");
        boolean pendingDropoff = false;
        for (var stop : stops) {
            if (stop.path("sequence").asInt(-1) == sequence) {
                text(stop, "/type", "DROPOFF");
                text(stop, "/status", "PENDING");
                pendingDropoff = true;
            }
        }
        assertTrue(pendingDropoff, "必须配置尚未接客的行程及其下车停靠点");
        error(request(base, "PUT", tripPath + "/stops/" + sequence + "/confirmation", token,
                Map.of("action", "DROP_OFF", "point", Map.of("latitude", 34.27, "longitude", 108.98),
                        "recordedAt", Instant.now().toString()), Map.of("Idempotency-Key", UUID.randomUUID().toString())),
                409, "INVALID_TRANSITION");
        var after = json(request(base, "GET", tripPath, token, null), 200);
        assertEquals(stops, array(after, "/stops"));
        assertEquals(before.path("status"), after.path("status"));
    }
}
