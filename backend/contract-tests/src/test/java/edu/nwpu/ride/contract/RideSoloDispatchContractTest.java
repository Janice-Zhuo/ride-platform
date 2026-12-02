package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideSoloDispatchContractTest extends HttpContract {
    @Test void createsImmediateSoloOrderWithSeatsAndLocationsFromQuote() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_PASSENGER_TOKEN";
        var pickup = Map.of("latitude", 34.25, "longitude", 108.95);
        var dropoff = Map.of("latitude", 34.27, "longitude", 108.98);
        var quoteRequest = Map.of("cityId", env("CONTRACT_ENABLED_CITY_ID"), "vehicleType", "ECONOMY",
                "modes", java.util.List.of("SOLO"), "seatCount", 2, "pickup", pickup, "dropoff", dropoff);
        var quote = array(json(request(base, "POST", "/api/ride/quotes", token, quoteRequest), 200), "/options").get(0);
        assertTrue(quote != null && quote.path("quoteId").isTextual(), "应返回可用于下单的独享报价");
        var order = json(request(base, "POST", "/api/ride/orders", token,
                Map.of("quoteId", quote.path("quoteId").textValue()),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 201);
        assertTrue(order.path("orderId").isTextual(), "应返回订单 ID");
        text(order, "/mode", "SOLO");
        assertTrue(order.path("seatCount").isIntegralNumber(), "订单座位数应为整数");
        assertEquals(2, order.path("seatCount").intValue());
        assertEquals(34.25, order.at("/pickup/latitude").asDouble());
        assertEquals(108.95, order.at("/pickup/longitude").asDouble());
        assertEquals(34.27, order.at("/dropoff/latitude").asDouble());
        assertEquals(108.98, order.at("/dropoff/longitude").asDouble());
    }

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
