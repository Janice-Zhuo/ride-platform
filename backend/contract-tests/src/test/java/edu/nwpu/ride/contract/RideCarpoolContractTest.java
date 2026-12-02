package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideCarpoolContractTest extends HttpContract {
    @Test
    @Timeout(50)
    void cancellingOneUnboardedPoolOrderPreservesTheOtherPassengersTrip() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String first = env("CONTRACT_POOL_CANCEL_ORDER_ID");
        String remaining = env("CONTRACT_POOL_REMAINING_ORDER_ID");
        String firstToken = "CONTRACT_PASSENGER_TOKEN";
        String remainingToken = "CONTRACT_OTHER_PASSENGER_TOKEN";
        assertNotEquals(first, remaining);

        var firstBefore = json(request(base, "GET", "/api/ride/orders/" + first, firstToken, null), 200);
        var remainingBefore = json(request(base, "GET", "/api/ride/orders/" + remaining, remainingToken, null), 200);
        text(firstBefore, "/mode", "POOL");
        text(firstBefore, "/status", "ACCEPTED");
        text(remainingBefore, "/mode", "POOL");
        text(remainingBefore, "/status", "IN_PROGRESS");
        String tripId = firstBefore.path("tripId").textValue();
        assertTrue(tripId != null && !tripId.isBlank(), "需预置两单共用的行程");
        text(remainingBefore, "/tripId", tripId);

        var response = json(request(base, "PUT", "/api/ride/orders/" + first + "/cancellation", firstToken,
                Map.of("reason", "acceptance fixture"), Map.of("Idempotency-Key", UUID.randomUUID().toString())), 200);
        text(response, "/status", "CANCELLED");
        var remainingAfter = json(request(base, "GET", "/api/ride/orders/" + remaining, remainingToken, null), 200);
        text(remainingAfter, "/orderId", remaining);
        text(remainingAfter, "/tripId", tripId);
        assertEquals(remainingBefore.path("status"), remainingAfter.path("status"));
    }

    @Test void pooledOrderReportsPoolMode() throws Exception {
        var orderId = env("CONTRACT_POOL_ORDER_ID");
        var result = json(request("CONTRACT_RIDE_URL", "GET", "/api/ride/orders/" + orderId,
                "CONTRACT_PASSENGER_TOKEN", null), 200);
        text(result, "/orderId", orderId);
        text(result, "/mode", "POOL");
    }
}
