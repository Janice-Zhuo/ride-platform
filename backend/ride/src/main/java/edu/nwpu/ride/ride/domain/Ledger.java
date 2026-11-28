package edu.nwpu.ride.ride.domain;

/** Implementations commit balance changes, journal entries and affected order status together. */
public interface Ledger {
    void grant(String requestId, long operatorId, long accountId, long amountFen, String reason);
    void pay(String requestId, long passengerId, long orderId);
    void refund(String requestId, long operatorId, long orderId, long amountFen, String reason);
}
