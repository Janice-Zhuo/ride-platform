package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertTrue;

import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class IdentityEmailAuthContractTest extends HttpContract {
    @Test void emailChallengeHasExpiryAndRetryWindow() throws Exception {
        var response = json(request("CONTRACT_IDENTITY_URL", "POST", "/api/identity/email-codes", null,
                Map.of("email", env("CONTRACT_TEST_EMAIL"), "purpose", "LOGIN")), 202);
        assertTrue(response.path("challengeId").isTextual());
        Instant.parse(response.path("expiresAt").asText());
        assertTrue(response.path("retryAfterSeconds").isIntegralNumber());
    }
    @Test void profileRequiresLogin() throws Exception {
        status(request("CONTRACT_IDENTITY_URL", "GET", "/api/identity/me", null, null), 401);
    }
}
