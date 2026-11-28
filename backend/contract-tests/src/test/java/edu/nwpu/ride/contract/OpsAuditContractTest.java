package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.assertFalse;

import java.time.Instant;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class OpsAuditContractTest extends HttpContract {
    @Test void adminCanReadFilteredAuditRecords() throws Exception {
        String target = env("CONTRACT_AUDIT_TARGET_ID");
        var result = json(request("CONTRACT_OPERATIONS_URL", "GET", "/api/operations/admin/audit-logs?targetId=" + target,
                "CONTRACT_ADMIN_TOKEN", null), 200);
        var items = array(result, "/items");
        assertFalse(items.isEmpty());
        for (var record : items) {
            text(record, "/targetId", target);
            assertTrue(record.path("actorId").isTextual());
            Instant.parse(record.path("occurredAt").asText());
        }
    }
    @Test void passengerCannotReadAuditRecords() throws Exception {
        status(request("CONTRACT_OPERATIONS_URL", "GET", "/api/operations/admin/audit-logs",
                "CONTRACT_PASSENGER_TOKEN", null), 403);
    }
}
