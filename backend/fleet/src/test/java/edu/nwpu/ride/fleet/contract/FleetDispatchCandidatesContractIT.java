package edu.nwpu.ride.fleet.contract;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;

class FleetDispatchCandidatesContractIT {
    private static final String PATH = "/internal/fleet/dispatch-candidates/search";
    private static final Map<String, Object> QUERY = Map.of(
            "cityId", "610100",
            "pickup", Map.of("latitude", 34.25, "longitude", 108.95),
            "radiusMeters", 1000,
            "limit", 10);
    private static FleetContractHttp http;
    private static String token;

    @BeforeAll
    static void configure() {
        http = new FleetContractHttp("CONTRACT_FLEET_URL");
        token = FleetContractHttp.requiredEnv("CONTRACT_SERVICE_TOKEN");
    }

    @Test
    void returnsOnlyEligibleDriversSortedByDistance() throws Exception {
        JsonNode candidates = search(QUERY);
        assertEquals(2, candidates.size());
        double near = assertCandidate(candidates.get(0), fixture("NEAR_CANDIDATE_DRIVER_ID", "101"),
                fixture("NEAR_CANDIDATE_VEHICLE_ID", "501"));
        double far = assertCandidate(candidates.get(1), fixture("FAR_CANDIDATE_DRIVER_ID", "102"),
                fixture("FAR_CANDIDATE_VEHICLE_ID", "502"));
        assertTrue(near >= 0 && near < far && far <= 1000);
    }

    @Test
    void appliesLimitAfterSorting() throws Exception {
        JsonNode candidates = search(queryWith("limit", 1));
        assertEquals(1, candidates.size());
        assertCandidate(candidates.get(0), fixture("NEAR_CANDIDATE_DRIVER_ID", "101"),
                fixture("NEAR_CANDIDATE_VEHICLE_ID", "501"));
    }

    @Test
    void noCandidatesReturnsEmptyArray() throws Exception {
        assertEquals(0, search(queryWith("radiusMeters", 10)).size());
    }

    @Test
    void missingServiceTokenReturnsUnauthorized() throws Exception {
        assertEquals(401, http.send("POST", PATH, QUERY, null).statusCode());
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalidQueries")
    void rejectsInvalidRequest(String scenario, Map<String, Object> query) throws Exception {
        http.expectError(http.send("POST", PATH, query, token), 400, "INVALID_REQUEST");
    }

    static Stream<Arguments> invalidQueries() {
        return Stream.of(
                Arguments.of("缺少城市 ID", queryWith("cityId", null)),
                Arguments.of("城市 ID 为数字", queryWith("cityId", 610100)),
                Arguments.of("纬度越界", queryWith("pickup", Map.of("latitude", 91, "longitude", 108.95))),
                Arguments.of("经度越界", queryWith("pickup", Map.of("latitude", 34.25, "longitude", -181))),
                Arguments.of("搜索半径为零", queryWith("radiusMeters", 0)),
                Arguments.of("搜索半径不是整数", queryWith("radiusMeters", 1.5)),
                Arguments.of("结果上限为零", queryWith("limit", 0)));
    }

    private static Map<String, Object> queryWith(String key, Object value) {
        Map<String, Object> query = new LinkedHashMap<>(QUERY);
        if (value == null) {
            query.remove(key);
        } else {
            query.put(key, value);
        }
        return query;
    }

    private JsonNode search(Map<String, Object> query) throws Exception {
        JsonNode candidates = http.expectJson(http.send("POST", PATH, query, token), 200).path("candidates");
        assertTrue(candidates.isArray(), "candidates 必须为数组");
        return candidates;
    }

    private static String fixture(String name, String fallback) {
        return System.getenv().getOrDefault("CONTRACT_" + name, fallback);
    }

    private double assertCandidate(JsonNode candidate, String driverId, String vehicleId) {
        assertEquals(driverId, candidate.path("driverId").textValue());
        assertEquals(vehicleId, candidate.path("vehicleId").textValue());
        JsonNode distance = candidate.path("distanceMeters");
        assertTrue(distance.isNumber() && Double.isFinite(distance.asDouble()));
        return distance.asDouble();
    }
}
