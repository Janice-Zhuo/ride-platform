package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class WalletPaymentRefundContractTest extends HttpContract {
    @Test void insufficientBalanceDoesNotChangeBalanceOrEntries() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_LOW_BALANCE_TOKEN";
        var before = json(request(base, "GET", "/api/ride/wallet", token, null), 200);
        var entries = array(json(request(base, "GET", "/api/ride/wallet/entries", token, null), 200), "/items");
        String path = "/api/ride/orders/" + env("CONTRACT_UNAFFORDABLE_ORDER_ID") + "/payment";
        error(request(base, "POST", path, token, null, Map.of("Idempotency-Key", UUID.randomUUID().toString())),
                409, "INSUFFICIENT_BALANCE");
        assertEquals(before, json(request(base, "GET", "/api/ride/wallet", token, null), 200));
        assertEquals(entries, array(json(request(base, "GET", "/api/ride/wallet/entries", token, null), 200), "/items"));
    }
    @Test void unpaidOrderCannotBeRefunded() throws Exception {
        String path = "/api/ride/admin/orders/" + env("CONTRACT_UNAFFORDABLE_ORDER_ID") + "/refunds";
        error(request("CONTRACT_RIDE_URL", "POST", path, "CONTRACT_ADMIN_TOKEN", Map.of("reason", "JUnit fixture"),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 409, "REFUND_NOT_ALLOWED");
    }
}
