package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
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

    @Test
    @Timeout(55)
    void rejectedSoloOfferGoesToNextDriverAndAcceptanceAssignsTheOrder() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String firstToken = "CONTRACT_DRIVER_TOKEN";
        String nextToken = "CONTRACT_NEXT_DRIVER_TOKEN";
        String passengerToken = "CONTRACT_PASSENGER_TOKEN";
        String orderId = env("CONTRACT_PENDING_SOLO_ORDER_ID");
        String nextDriverId = env("CONTRACT_NEXT_DRIVER_ID");
        String orderPath = "/api/ride/orders/" + orderId;
        text(json(request(base, "GET", orderPath, passengerToken, null), 200), "/status", "MATCHING");
        String firstOffer = awaitOffer(base, firstToken, orderId);
        status(request(base, "PUT", orderPath + "/rejection", firstToken, Map.of("offerId", firstOffer),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 204);
        String nextOffer = awaitOffer(base, nextToken, orderId);
        assertNotEquals(firstOffer, nextOffer);
        var accepted = json(request(base, "POST", orderPath + "/acceptance", nextToken, Map.of("offerId", nextOffer),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 200);
        text(accepted, "/status", "ACCEPTED");
        var visibleToPassenger = json(request(base, "GET", orderPath, passengerToken, null), 200);
        text(visibleToPassenger, "/orderId", orderId);
        text(visibleToPassenger, "/driverId", nextDriverId);
    }

    private String awaitOffer(String base, String token, String orderId) throws Exception {
        long deadline = System.nanoTime() + Duration.ofSeconds(8).toNanos();
        do {
            var offers = array(json(request(base, "GET", "/api/ride/driver/offers", token, null), 200), "/items");
            for (JsonNode offer : offers) {
                if (orderId.equals(offer.path("orderId").textValue())) {
                    String offerId = offer.path("offerId").textValue();
                    assertTrue(offerId != null && !offerId.isBlank(), "派单应有 ID");
                    return offerId;
                }
            }
            Thread.sleep(100);
        } while (System.nanoTime() < deadline);
        throw new AssertionError("未找到订单 " + orderId + " 的司机派单，账号配置项 " + token);
    }
}
