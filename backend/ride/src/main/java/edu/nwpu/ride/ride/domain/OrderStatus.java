package edu.nwpu.ride.ride.domain;

public enum OrderStatus {
    MATCHING, ACCEPTED, DRIVER_ARRIVED, IN_PROGRESS, AWAITING_PAYMENT, COMPLETED,
    CANCELLED, MATCH_FAILED;

    public boolean canTransitionTo(OrderStatus next) {
        return switch (this) {
            case MATCHING -> next == ACCEPTED || next == CANCELLED || next == MATCH_FAILED;
            case ACCEPTED -> next == DRIVER_ARRIVED || next == CANCELLED;
            case DRIVER_ARRIVED -> next == IN_PROGRESS || next == CANCELLED;
            case IN_PROGRESS -> next == AWAITING_PAYMENT;
            case AWAITING_PAYMENT -> next == COMPLETED;
            case COMPLETED, CANCELLED, MATCH_FAILED -> false;
        };
    }
}
