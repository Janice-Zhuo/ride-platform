package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.HashSet;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class RideMapQuoteContractTest extends HttpContract {
    static Map<String, Object> query(String city, double latitude, String... modes) {
        return Map.of("cityId", env(city), "vehicleType", "ECONOMY", "modes", List.of(modes), "seatCount", 1,
                "pickup", Map.of("latitude", latitude, "longitude", 108.95),
                "dropoff", Map.of("latitude", 34.27, "longitude", 108.98));
    }
    @Test void returnsBothRequestedQuoteModes() throws Exception {
        var response = json(request("CONTRACT_RIDE_URL", "POST", "/api/ride/quotes", "CONTRACT_PASSENGER_TOKEN",
                query("CONTRACT_ENABLED_CITY_ID", 34.25, "SOLO", "POOL")), 200);
        var modes = new HashSet<String>();
        var options = array(response, "/options");
        assertEquals(2, options.size());
        options.forEach(option -> {
            modes.add(option.path("mode").asText());
            assertTrue(option.path("pricingVersion").isIntegralNumber());
        });
        assertEquals(Set.of("SOLO", "POOL"), modes);
    }
    @Test void rejectsOutOfRangeLatitude() throws Exception {
        error(request("CONTRACT_RIDE_URL", "POST", "/api/ride/quotes", "CONTRACT_PASSENGER_TOKEN",
                query("CONTRACT_ENABLED_CITY_ID", 91, "SOLO")), 400, "INVALID_REQUEST");
    }

    @Test
    void quotesPreserveTheTwoPassengerRequestAndReturnIntegerCents() throws Exception {
        var body = new HashMap<>(query("CONTRACT_ENABLED_CITY_ID", 34.25, "SOLO", "POOL"));
        body.put("seatCount", 2);
        var options = array(json(request("CONTRACT_RIDE_URL", "POST", "/api/ride/quotes",
                "CONTRACT_PASSENGER_TOKEN", body), 200), "/options");
        assertEquals(2, options.size());
        var returnedModes = new HashSet<String>();
        for (var option : options) {
            returnedModes.add(option.path("mode").asText());
            var seats = option.path("seatCount");
            assertTrue(seats.isIntegralNumber());
            assertEquals(2, seats.intValue());
            var fare = option.path("estimatedFareCents");
            assertTrue(fare.isIntegralNumber() && fare.longValue() > 0, "报价应为正整数分");
        }
        assertEquals(Set.of("SOLO", "POOL"), returnedModes);
    }
}
