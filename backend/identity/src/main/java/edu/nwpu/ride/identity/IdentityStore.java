package edu.nwpu.ride.identity;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.HexFormat;
import java.util.Map;

final class IdentityStore {
    private final ObjectMapper mapper;
    private final Path file;
    private State state;

    IdentityStore(ObjectMapper mapper, Path file) throws IOException {
        this.mapper = mapper;
        this.file = file.toAbsolutePath();
        state = Files.exists(this.file)
                ? mapper.readValue(this.file.toFile(), State.class)
                : new State(Map.of(), Map.of());
    }

    State state() {
        return state;
    }

    void save(Map<String, Profile> profiles, Map<String, Session> sessions) throws IOException {
        State next = new State(Map.copyOf(profiles), Map.copyOf(sessions));
        Path parent = file.getParent();
        Files.createDirectories(parent);
        Path temporary = Files.createTempFile(parent, ".identity-", ".tmp");
        try {
            mapper.writeValue(temporary.toFile(), next);
            Files.move(temporary, file, StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            state = next;
        } finally {
            Files.deleteIfExists(temporary);
        }
    }

    static String tokenKey(String token) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(token.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    record Profile(String accountId, String email, String displayName, String avatarUrl) {}
    record Session(String email, String role, Instant expiresAt) {}
    record State(Map<String, Profile> profiles, Map<String, Session> sessions) {}
}
