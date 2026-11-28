package edu.nwpu.ride.ride.domain;

public record PoolConstraints(int maxWaitSeconds, int maxDetourMeters, int maxDelaySeconds) {
    public PoolConstraints {
        if (maxWaitSeconds < 0 || maxDetourMeters < 0 || maxDelaySeconds < 0) {
            throw new IllegalArgumentException("Pool limits must be non-negative");
        }
    }

    public boolean allows(boolean sameCity, int assignedOrders, int seatsAvailable,
                          int seatsRequested, int waitSeconds, int detourMeters, int delaySeconds) {
        return sameCity && assignedOrders >= 0 && assignedOrders < 2
                && seatsRequested > 0 && seatsRequested <= seatsAvailable
                && waitSeconds >= 0 && waitSeconds <= maxWaitSeconds
                && detourMeters >= 0 && detourMeters <= maxDetourMeters
                && delaySeconds >= 0 && delaySeconds <= maxDelaySeconds;
    }
}
