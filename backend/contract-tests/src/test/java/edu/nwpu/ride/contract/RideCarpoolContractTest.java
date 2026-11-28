package edu.nwpu.ride.contract;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideCarpoolContractTest extends HttpContract {
    @Test void pooledOrderReportsPoolMode() throws Exception {
        var orderId = env("CONTRACT_POOL_ORDER_ID");
        var result = json(request("CONTRACT_RIDE_URL", "GET", "/api/ride/orders/" + orderId,
                "CONTRACT_PASSENGER_TOKEN", null), 200);
        text(result, "/orderId", orderId);
        text(result, "/mode", "POOL");
    }
}
