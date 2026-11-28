package edu.nwpu.ride.contract;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class FleetDriverReviewContractTest extends HttpContract {
    @Test void driverCanReadOwnPendingApplication() throws Exception {
        var result = json(request("CONTRACT_FLEET_URL", "GET", "/api/fleet/drivers/me/application",
                "CONTRACT_PENDING_DRIVER_TOKEN", null), 200);
        text(result, "/applicationId", env("CONTRACT_APPLICATION_ID"));
        text(result, "/status", "PENDING");
    }
    @Test void driverCannotReadAdminApplicationList() throws Exception {
        status(request("CONTRACT_FLEET_URL", "GET", "/api/fleet/admin/drivers",
                "CONTRACT_PENDING_DRIVER_TOKEN", null), 403);
    }
}
