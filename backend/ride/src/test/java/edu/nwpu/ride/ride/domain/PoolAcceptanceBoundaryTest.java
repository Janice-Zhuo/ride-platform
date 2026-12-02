package edu.nwpu.ride.ride.domain;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

class PoolAcceptanceBoundaryTest {
    private static final int FORTY_FIVE_MINUTES = 45 * 60;

    @Test
    void rejectsARequestThatExceedsAvailableSeats() {
        var constraints = new PoolConstraints(600, 1000, FORTY_FIVE_MINUTES);
        assertTrue(constraints.allows(true, 1, 2, 2, 120, 300, 180));
        assertFalse(constraints.allows(true, 1, 1, 2, 120, 300, 180));
    }

    @Test
    void allowsExactlyFortyFiveMinutesButRejectsAnExtraSecond() {
        var constraints = new PoolConstraints(600, 1000, FORTY_FIVE_MINUTES);
        assertTrue(constraints.allows(true, 1, 2, 1, 120, 300, FORTY_FIVE_MINUTES));
        assertFalse(constraints.allows(true, 1, 2, 1, 120, 300, FORTY_FIVE_MINUTES + 1));
    }

    @Test
    void aTenMinuteLimitRejectsAnEighteenMinuteDelay() {
        var constraints = new PoolConstraints(600, 1000, 10 * 60);
        assertTrue(constraints.allows(true, 1, 2, 1, 120, 300, 10 * 60));
        assertFalse(constraints.allows(true, 1, 2, 1, 120, 300, 18 * 60));
    }
}
