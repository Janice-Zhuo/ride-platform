package edu.nwpu.ride.contract;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class OpsUserGuideContractTest extends HttpContract {
    private String guide(String fixture) {
        return "/api/operations/guides/" + env(fixture) + "?cityId=" + env("CONTRACT_ENABLED_CITY_ID");
    }
    @Test void publishedGuideIsVisible() throws Exception {
        var result = json(request("CONTRACT_OPERATIONS_URL", "GET", guide("CONTRACT_PUBLISHED_GUIDE_ID"),
                "CONTRACT_PASSENGER_TOKEN", null), 200);
        text(result, "/guideId", env("CONTRACT_PUBLISHED_GUIDE_ID"));
        text(result, "/status", "PUBLISHED");
    }
    @Test void draftIsNotAvailableToPassenger() throws Exception {
        status(request("CONTRACT_OPERATIONS_URL", "GET", guide("CONTRACT_DRAFT_GUIDE_ID"),
                "CONTRACT_PASSENGER_TOKEN", null), 404);
    }
}
