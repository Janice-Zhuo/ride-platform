package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class OpsCityPricingContractTest extends HttpContract {
    private String pricing(String city) {
        return "/internal/operations/cities/" + env(city) + "/pricing/ECONOMY";
    }
    @Test void enabledCityReturnsRequestedVehicleRule() throws Exception {
        var result = json(request("CONTRACT_OPERATIONS_URL", "GET", pricing("CONTRACT_ENABLED_CITY_ID"),
                "CONTRACT_SERVICE_TOKEN", null), 200);
        text(result, "/cityId", env("CONTRACT_ENABLED_CITY_ID"));
        text(result, "/vehicleType", "ECONOMY");
        assertTrue(result.path("baseFareCents").isIntegralNumber());
    }
    @Test void disabledCityRejectsPricingLookup() throws Exception {
        error(request("CONTRACT_OPERATIONS_URL", "GET", pricing("CONTRACT_DISABLED_CITY_ID"),
                "CONTRACT_SERVICE_TOKEN", null), 409, "CITY_DISABLED");
    }
}
