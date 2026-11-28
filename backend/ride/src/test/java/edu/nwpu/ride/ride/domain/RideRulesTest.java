package edu.nwpu.ride.ride.domain;

import org.junit.jupiter.api.Test;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class RideRulesTest {
    @Test
    void acceptsOnlyValidOrderTransitions() {
        assertTrue(OrderStatus.MATCHING.canTransitionTo(OrderStatus.ACCEPTED));
        assertTrue(OrderStatus.DRIVER_ARRIVED.canTransitionTo(OrderStatus.IN_PROGRESS));
        assertTrue(OrderStatus.AWAITING_PAYMENT.canTransitionTo(OrderStatus.COMPLETED));
        assertFalse(OrderStatus.MATCHING.canTransitionTo(OrderStatus.COMPLETED));
        assertFalse(OrderStatus.CANCELLED.canTransitionTo(OrderStatus.ACCEPTED));
        assertFalse(OrderStatus.COMPLETED.canTransitionTo(OrderStatus.AWAITING_PAYMENT));
    }

    @Test
    void enforcesPoolingCapacityAndRouteLimits() {
        var limits = new PoolConstraints(120, 2000, 300);

        assertTrue(limits.allows(true, 1, 1, 1, 120, 2000, 300));
        assertFalse(limits.allows(true, 2, 1, 1, 120, 2000, 300));
        assertFalse(limits.allows(true, 1, 1, 2, 120, 2000, 300));
        assertFalse(limits.allows(false, 1, 1, 1, 120, 2000, 300));
        assertFalse(limits.allows(true, 1, 1, 1, 121, 2000, 300));
        assertFalse(limits.allows(true, 1, 1, 1, 120, 2001, 300));
        assertFalse(limits.allows(true, 1, 1, 1, 120, 2000, 301));
    }
}
