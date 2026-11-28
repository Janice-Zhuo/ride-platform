package edu.nwpu.ride.contract;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideSoloDispatchContractTest extends HttpContract {
    @Test void expiredQuoteCannotCreateAnOrder() throws Exception {
        error(request("CONTRACT_RIDE_URL", "POST", "/api/ride/orders", "CONTRACT_PASSENGER_TOKEN",
                Map.of("quoteId", env("CONTRACT_EXPIRED_QUOTE_ID")), Map.of("Idempotency-Key", UUID.randomUUID().toString())),
                409, "QUOTE_EXPIRED");
    }
    @Test void driversCanListTheirOffers() throws Exception {
        array(json(request("CONTRACT_RIDE_URL", "GET", "/api/ride/driver/offers",
                "CONTRACT_DRIVER_TOKEN", null), 200), "/items");
    }
}
