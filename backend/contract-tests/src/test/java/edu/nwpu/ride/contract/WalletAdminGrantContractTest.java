package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class WalletAdminGrantContractTest extends HttpContract {
    @Test void replayReturnsSameOperationAndRejectsChangedAmount() throws Exception {
        String path = "/api/ride/admin/grants";
        String account = env("CONTRACT_GRANT_ACCOUNT_ID");
        var headers = Map.of("Idempotency-Key", UUID.randomUUID().toString());
        var input = Map.of("accountId", account, "amountCents", 100, "reason", "JUnit isolated fixture");
        var first = json(request("CONTRACT_RIDE_URL", "POST", path, "CONTRACT_ADMIN_TOKEN", input, headers), 201);
        var replay = json(request("CONTRACT_RIDE_URL", "POST", path, "CONTRACT_ADMIN_TOKEN", input, headers), 201);
        assertTrue(first.path("operationId").isTextual());
        assertEquals(first, replay);
        text(first, "/accountId", account);
        error(request("CONTRACT_RIDE_URL", "POST", path, "CONTRACT_ADMIN_TOKEN",
                Map.of("accountId", account, "amountCents", 101, "reason", "JUnit isolated fixture"), headers),
                409, "IDEMPOTENCY_CONFLICT");
    }
    @Test void passengerCannotGrant() throws Exception {
        status(request("CONTRACT_RIDE_URL", "POST", "/api/ride/admin/grants", "CONTRACT_PASSENGER_TOKEN",
                Map.of("accountId", env("CONTRACT_GRANT_ACCOUNT_ID"), "amountCents", 100, "reason", "JUnit fixture"),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 403);
    }
}
