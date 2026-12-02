package edu.nwpu.ride.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.Timeout;

@Timeout(25)
class WalletPaymentRefundContractTest extends HttpContract {
    @Test
    @Timeout(55)
    void retryingTheSamePaymentDebitsOnlyOnce() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_FUNDED_PASSENGER_TOKEN";
        String orderId = env("CONTRACT_PAYABLE_ORDER_ID");
        String orderPath = "/api/ride/orders/" + orderId;
        String walletPath = "/api/ride/wallet";
        var order = json(request(base, "GET", orderPath, token, null), 200);
        text(order, "/status", "AWAITING_PAYMENT");
        var fare = order.path("fareCents");
        var before = json(request(base, "GET", walletPath, token, null), 200).path("balanceCents");
        assertTrue(fare.isIntegralNumber() && fare.longValue() > 0, "测试订单应有正整数分金额");
        assertTrue(before.isIntegralNumber() && before.longValue() >= fare.longValue(), "测试钱包余额不足");

        var headers = Map.of("Idempotency-Key", UUID.randomUUID().toString());
        var first = request(base, "POST", orderPath + "/payment", token, null, headers);
        assertTrue(first.statusCode() / 100 == 2, "首次支付应成功");
        var operation = json(first, first.statusCode());
        String operationId = operation.path("operationId").textValue();
        assertTrue(operationId != null && !operationId.isBlank(), "应返回支付操作 ID");
        text(operation, "/type", "PAYMENT");
        text(operation, "/orderId", orderId);

        var retry = request(base, "POST", orderPath + "/payment", token, null, headers);
        assertTrue(retry.statusCode() / 100 == 2, "重复请求应返回成功结果");
        text(json(retry, retry.statusCode()), "/operationId", operationId);
        var after = json(request(base, "GET", walletPath, token, null), 200).path("balanceCents");
        assertTrue(after.isIntegralNumber(), "余额必须为整数分");
        assertEquals(before.longValue() - fare.longValue(), after.longValue());
        text(json(request(base, "GET", orderPath, token, null), 200), "/status", "COMPLETED");
    }

    @Test void insufficientBalanceDoesNotChangeBalanceOrEntries() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_LOW_BALANCE_TOKEN";
        var before = json(request(base, "GET", "/api/ride/wallet", token, null), 200);
        var entries = array(json(request(base, "GET", "/api/ride/wallet/entries", token, null), 200), "/items");
        String path = "/api/ride/orders/" + env("CONTRACT_UNAFFORDABLE_ORDER_ID");
        text(json(request(base, "GET", path, token, null), 200), "/status", "AWAITING_PAYMENT");
        error(request(base, "POST", path + "/payment", token, null, Map.of("Idempotency-Key", UUID.randomUUID().toString())),
                409, "INSUFFICIENT_BALANCE");
        text(json(request(base, "GET", path, token, null), 200), "/status", "AWAITING_PAYMENT");
        assertEquals(before, json(request(base, "GET", "/api/ride/wallet", token, null), 200));
        assertEquals(entries, array(json(request(base, "GET", "/api/ride/wallet/entries", token, null), 200), "/items"));
    }
    @Test void unpaidOrderCannotBeRefunded() throws Exception {
        String path = "/api/ride/admin/orders/" + env("CONTRACT_UNAFFORDABLE_ORDER_ID") + "/refunds";
        error(request("CONTRACT_RIDE_URL", "POST", path, "CONTRACT_ADMIN_TOKEN", Map.of("reason", "JUnit fixture"),
                Map.of("Idempotency-Key", UUID.randomUUID().toString())), 409, "REFUND_NOT_ALLOWED");
    }

    @Test
    @Timeout(50)
    void payerSettlesOneAccountShareForTheTwoPassengerOrder() throws Exception {
        String base = "CONTRACT_RIDE_URL";
        String token = "CONTRACT_GROUP_PAYER_TOKEN";
        String orderId = env("CONTRACT_GROUP_PAYABLE_ORDER_ID");
        String orderPath = "/api/ride/orders/" + orderId;
        String walletPath = "/api/ride/wallet";
        var order = json(request(base, "GET", orderPath, token, null), 200);
        text(order, "/mode", "POOL");
        text(order, "/status", "AWAITING_PAYMENT");
        assertEquals(2, order.path("seatCount").intValue());
        // Two accounts split a 3000-cent shared segment and each pays a 10% platform fee.
        int accountFareCents = 1650;
        assertEquals(accountFareCents, order.path("fareCents").intValue());
        var before = json(request(base, "GET", walletPath, token, null), 200).path("balanceCents");
        assertTrue(before.isIntegralNumber() && before.longValue() >= accountFareCents, "测试钱包余额不足");

        var paid = request(base, "POST", orderPath + "/payment", token, null,
                Map.of("Idempotency-Key", UUID.randomUUID().toString()));
        assertTrue(paid.statusCode() / 100 == 2, "支付应成功");
        var operation = json(paid, paid.statusCode());
        text(operation, "/type", "PAYMENT");
        text(operation, "/orderId", orderId);
        var after = json(request(base, "GET", walletPath, token, null), 200).path("balanceCents");
        assertTrue(after.isIntegralNumber(), "余额必须为整数分");
        assertEquals(before.longValue() - accountFareCents, after.longValue());
        text(json(request(base, "GET", orderPath, token, null), 200), "/status", "COMPLETED");
    }
}
