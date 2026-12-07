package edu.nwpu.ride.identity;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.security.SecureRandom;
import java.time.Instant;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.stream.Collectors;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseEntity;
import org.springframework.mail.MailException;
import org.springframework.mail.SimpleMailMessage;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.web.bind.annotation.*;

@RestController

class IdentityController {
    private static final int RETRY_SECONDS = 60;
    private static final int CODE_SECONDS = 300;
    private final SecureRandom random = new SecureRandom();
    private final Map<String, Challenge> challenges = new HashMap<>();
    private final Map<String, Instant> lastSent = new HashMap<>();
    private final IdentityStore store;
    private final Set<String> drivers;
    private final Set<String> admins;
    private final JavaMailSender mail;
    private final ObjectMapper json;
    private final String mailbox;

    IdentityController(JavaMailSender mail, ObjectMapper json,
                       @Value("${identity.test-mailbox:}") String mailbox,
                       @Value("${identity.state-file:./data/identity.json}") String stateFile,
                       @Value("${identity.driver-emails:}") String driverEmails,
                       @Value("${identity.admin-emails:}") String adminEmails) throws IOException {
        this.store = new IdentityStore(json, Path.of(stateFile));
        this.drivers = configuredEmails(driverEmails);
        this.admins = configuredEmails(adminEmails);
        this.mail = mail;
        this.json = json;
        this.mailbox = mailbox;
    }

    @PostMapping("/api/identity/email-codes")
    synchronized ResponseEntity<?> sendCode(@RequestBody Map<String, String> input) {
        String email = email(input);
        if (email.length() > 254 || !email.matches("[^\\s@]+@[^\\s@]+\\.[^\\s@]+")
                || !"LOGIN".equals(input.get("purpose"))) {
            return error(400, "INVALID_REQUEST");
        }
        Instant now = Instant.now();
        lastSent.values().removeIf(sent -> !now.isBefore(sent.plusSeconds(RETRY_SECONDS)));
        challenges.values().removeIf(item -> !now.isBefore(item.expiresAt.plusSeconds(CODE_SECONDS)));
        if (lastSent.containsKey(email) || challenges.size() >= 10_000) return error(429, "RATE_LIMITED");
        String id = UUID.randomUUID().toString();
        String code = String.format(Locale.ROOT, "%06d", random.nextInt(mailbox.isBlank() ? 1_000_000 : 100_000));
        Instant expires = now.plusSeconds(CODE_SECONDS);
        try {
            if (mailbox.isBlank()) {
                var message = new SimpleMailMessage();
                message.setTo(email);
                message.setSubject("Ride platform login code");
                message.setText(code);
                mail.send(message);
            } else {
                Files.writeString(Path.of(mailbox), json.writeValueAsString(
                        Map.of("email", email, "code", code, "expiresAt", expires.toString())) + "\n",
                        StandardOpenOption.CREATE, StandardOpenOption.APPEND);
            }
        } catch (IOException | MailException failure) {
            return error(503, "EMAIL_UNAVAILABLE");
        }
        lastSent.put(email, now);
        challenges.put(id, new Challenge(email, code, expires));
        return ResponseEntity.accepted().body(Map.of(
                "challengeId", id, "expiresAt", expires.toString(), "retryAfterSeconds", RETRY_SECONDS));
    }

    @PostMapping("/api/identity/sessions")
    synchronized ResponseEntity<?> login(@RequestBody Map<String, String> input) throws IOException {
        Challenge challenge = challenges.get(input.get("challengeId"));
        if (challenge == null || !challenge.email.equals(email(input))) return error(400, "CODE_INVALID");
        Instant now = Instant.now();
        if (!now.isBefore(challenge.expiresAt)) return error(410, "CODE_EXPIRED");
        if (challenge.used) return error(409, "CODE_USED");
        if (challenge.attempts >= 5 || !challenge.code.equals(input.get("code"))) {
            if (challenge.attempts < 5) challenge.attempts++;
            return error(400, "CODE_INVALID");
        }
        String role = input.get("role");
        Set<String> roles = roles(challenge.email);
        if (role == null || !roles.contains(role)) return error(403, "ROLE_UNAVAILABLE");
        var profiles = new HashMap<>(store.state().profiles());
        var sessions = new HashMap<>(store.state().sessions());
        var prior = profiles.get(challenge.email);
        var profile = new IdentityStore.Profile(prior == null ? UUID.randomUUID().toString() : prior.accountId(),
                challenge.email, prior == null ? "" : prior.displayName(), prior == null ? "" : prior.avatarUrl());
        profiles.put(profile.email(), profile);
        sessions.values().removeIf(session -> !now.isBefore(session.expiresAt()));
        String token = UUID.randomUUID().toString();
        Instant expires = now.plusSeconds(3600);
        sessions.put(IdentityStore.tokenKey(token), new IdentityStore.Session(profile.email(), role, expires));
        store.save(profiles, sessions);
        challenge.used = true;
        return ResponseEntity.ok(Map.of("accessToken", token, "activeRole", role,
                "expiresAt", expires.toString(), "profile", profileView(profile)));
    }

    @GetMapping("/api/identity/me")
    synchronized ResponseEntity<?> me(@RequestHeader(value = "Authorization", required = false) String auth) {
        var session = session(auth);
        return session == null ? error(401, "UNAUTHENTICATED") : ResponseEntity.ok(sessionProfile(session));
    }

    @PatchMapping("/api/identity/me")
    synchronized ResponseEntity<?> update(@RequestHeader(value = "Authorization", required = false) String auth,
                                           @RequestBody Map<String, String> input) throws IOException {
        var session = session(auth);
        if (session == null) return error(401, "UNAUTHENTICATED");
        if (input.isEmpty() || !Set.of("displayName", "avatarUrl").containsAll(input.keySet())
                || input.containsValue(null)) return error(400, "INVALID_REQUEST");
        var profiles = new HashMap<>(store.state().profiles());
        var prior = profiles.get(session.email());
        String name = input.getOrDefault("displayName", prior.displayName());
        String avatar = input.getOrDefault("avatarUrl", prior.avatarUrl());
        if ((input.containsKey("displayName") && name.isBlank()) || name.length() > 64 || avatar.length() > 2048) {
            return error(400, "INVALID_REQUEST");
        }
        var profile = new IdentityStore.Profile(prior.accountId(), prior.email(), name, avatar);
        profiles.put(session.email(), profile);
        store.save(profiles, store.state().sessions());
        return ResponseEntity.ok(profileView(profile));
    }

    @DeleteMapping("/api/identity/sessions/current")
    synchronized ResponseEntity<?> logout(@RequestHeader(value = "Authorization", required = false) String auth) throws IOException {
        if (session(auth) == null) return error(401, "UNAUTHENTICATED");
        var sessions = new HashMap<>(store.state().sessions());
        sessions.remove(IdentityStore.tokenKey(auth.substring(7)));
        store.save(store.state().profiles(), sessions);
        return ResponseEntity.noContent().build();
    }

    private IdentityStore.Session session(String authorization) {
        if (authorization == null || !authorization.startsWith("Bearer ")) return null;
        var session = store.state().sessions().get(IdentityStore.tokenKey(authorization.substring(7)));
        if (session == null || !Instant.now().isBefore(session.expiresAt())) return null;
        return roles(session.email()).contains(session.role()) ? session : null;
    }

    private Set<String> roles(String email) {
        Set<String> assigned = new HashSet<>();
        assigned.add("PASSENGER");
        if (drivers.contains(email)) assigned.add("DRIVER");
        if (admins.contains(email)) assigned.add("ADMIN");
        return assigned;
    }

    private Map<String, Object> sessionProfile(IdentityStore.Session session) {
        var profile = new HashMap<>(profileView(store.state().profiles().get(session.email())));
        profile.put("activeRole", session.role());
        return profile;
    }

    private Map<String, Object> profileView(IdentityStore.Profile profile) {
        return Map.of("accountId", profile.accountId(), "email", profile.email(),
                "displayName", profile.displayName(), "avatarUrl", profile.avatarUrl(),
                "roles", roles(profile.email()), "permissions", Set.of());
    }

    private static Set<String> configuredEmails(String values) {
        return Arrays.stream(values.split(",")).map(String::strip).filter(value -> !value.isEmpty())
                .map(value -> value.toLowerCase(Locale.ROOT)).collect(Collectors.toUnmodifiableSet());
    }

    private static String email(Map<String, String> data) {
        String value = data.get("email");
        return value == null ? "" : value.strip().toLowerCase(Locale.ROOT);
    }

    private static ResponseEntity<?> error(int status, String code) {
        return ResponseEntity.status(status).body(Map.of("code", code));
    }

    private static final class Challenge {
        final String email;
        final String code;
        final Instant expiresAt;
        int attempts;
        boolean used;

        Challenge(String email, String code, Instant expiresAt) {
            this.email = email;
            this.code = code;
            this.expiresAt = expiresAt;
        }
    }

}
