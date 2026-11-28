package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertTrue;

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
}
