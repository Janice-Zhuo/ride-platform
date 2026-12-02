package edu.nwpu.ride.fleet.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpResponse;
import java.util.Map;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;

class FleetVehicleBindingContractIT {
    private static final String BIND = "/dev-api/driver-car/bind";
    private static final String UNBIND = "/dev-api/driver-car/unbind";
    private static FleetContractHttp http;
    private static String token;
    private static Map<String, String> driverA;
    private static Map<String, String> driverB;

    @BeforeAll
    static void configure() {
        http = new FleetContractHttp("CONTRACT_BASE_URL");
        token = FleetContractHttp.requiredEnv("CONTRACT_ADMIN_TOKEN");
        String vehicleId = FleetContractHttp.requiredEnv("CONTRACT_VEHICLE_ID");
        String a = FleetContractHttp.requiredEnv("CONTRACT_DRIVER_A_ID");
        String b = FleetContractHttp.requiredEnv("CONTRACT_DRIVER_B_ID");
        assertNotEquals(a, b, "需要两个不同的测试司机");
        driverA = Map.of("driverId", a, "vehicleId", vehicleId);
        driverB = Map.of("driverId", b, "vehicleId", vehicleId);
    }

    @Test
    void missingAdminTokenReturnsUnauthorized() throws Exception {
        assertEquals(401, http.send("PUT", BIND, driverA, null).statusCode());
    }

    @Test
    void missingVehicleIdReturnsInvalidRequest() throws Exception {
        var request = Map.of("driverId", driverA.get("driverId"));
        http.expectError(http.send("PUT", BIND, request, token), 400, "INVALID_REQUEST");
    }

    @Test
    void preservesOriginalBindingOnConflictAndAllowsRebindingAfterUnbind() throws Exception {
        expectBound(driverA);
        expectBound(driverA);
        http.expectError(http.send("PUT", BIND, driverB, token), 409, "VEHICLE_ALREADY_BOUND");
        http.expectError(http.send("PUT", UNBIND, driverB, token), 409, "VEHICLE_BINDING_MISMATCH");
        expectBound(driverA);
        expectUnbound(driverA);
        http.expectError(http.send("PUT", UNBIND, driverA, token), 404, "BINDING_NOT_FOUND");
        expectBound(driverB);
        expectUnbound(driverB);
    }

    private void expectBound(Map<String, String> pair) throws Exception {
        JsonNode result = http.expectJson(http.send("PUT", BIND, pair, token), 200);
        assertEquals(pair.get("driverId"), result.path("driverId").textValue());
        assertEquals(pair.get("vehicleId"), result.path("vehicleId").textValue());
    }

    private void expectUnbound(Map<String, String> pair) throws Exception {
        HttpResponse<String> result = http.send("PUT", UNBIND, pair, token);
        assertEquals(204, result.statusCode());
        assertEquals("", result.body());
    }
}
