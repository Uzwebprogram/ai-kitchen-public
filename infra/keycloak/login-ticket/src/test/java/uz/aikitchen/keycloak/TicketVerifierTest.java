package uz.aikitchen.keycloak;

import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.Signature;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;

import static org.junit.jupiter.api.Assertions.*;

class TicketVerifierTest {

    static final String SUB = "019ab000-0000-7000-8000-000000000001";
    static final String JTI = "019ab000-0000-7000-8000-000000000002";
    static final String DEV = "019ab000-0000-7000-8000-000000000003";
    static final long NOW = 1_800_000_000L;

    final KeyPair keys = generate();
    final TicketVerifier verifier = new TicketVerifier(keys.getPublic(), "accounts", 60, 5);

    static KeyPair generate() {
        try {
            KeyPairGenerator g = KeyPairGenerator.getInstance("EC");
            g.initialize(new ECGenParameterSpec("secp256r1"));
            return g.generateKeyPair();
        } catch (Exception e) {
            throw new RuntimeException(e);
        }
    }

    String sign(KeyPair pair, String header, String claims) throws Exception {
        Base64.Encoder b = Base64.getUrlEncoder().withoutPadding();
        String input = b.encodeToString(header.getBytes(StandardCharsets.UTF_8)) + "." + b.encodeToString(claims.getBytes(StandardCharsets.UTF_8));
        Signature s = Signature.getInstance("SHA256withECDSAinP1363Format");
        s.initSign(pair.getPrivate());
        s.update(input.getBytes(StandardCharsets.US_ASCII));
        return input + "." + b.encodeToString(s.sign());
    }

    String claims(String iss, String aud, long iat, long exp) {
        return "{\"iss\":\"" + iss + "\",\"aud\":\"" + aud + "\",\"sub\":\"" + SUB + "\",\"jti\":\"" + JTI
                + "\",\"iat\":" + iat + ",\"exp\":" + exp + ",\"device_id\":\"" + DEV + "\",\"amr\":[\"sms\"]}";
    }

    static final String HEADER = "{\"alg\":\"ES256\",\"typ\":\"login-ticket+jwt\"}";

    @Test
    void acceptsValidTicket() throws Exception {
        TicketVerifier.Ticket t = verifier.verify(sign(keys, HEADER, claims("accounts", "customers", NOW, NOW + 30)), "customers", NOW);
        assertEquals(SUB, t.subject());
        assertEquals(DEV, t.deviceId());
        assertEquals("sms", t.method());
    }

    @Test
    void rejectsWrongAudienceIssuerKeyAndExpiry() throws Exception {
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, HEADER, claims("accounts", "staff", NOW, NOW + 30)), "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, HEADER, claims("other", "customers", NOW, NOW + 30)), "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(generate(), HEADER, claims("accounts", "customers", NOW, NOW + 30)), "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, HEADER, claims("accounts", "customers", NOW - 100, NOW - 70)), "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, HEADER, claims("accounts", "customers", NOW, NOW + 3600)), "customers", NOW));
    }

    @Test
    void rejectsOtherAlgorithmsAndTampering() throws Exception {
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, "{\"alg\":\"none\",\"typ\":\"login-ticket+jwt\"}", claims("accounts", "customers", NOW, NOW + 30)), "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () ->
                verifier.verify(sign(keys, "{\"alg\":\"ES256\",\"typ\":\"JWT\"}", claims("accounts", "customers", NOW, NOW + 30)), "customers", NOW));
        String good = sign(keys, HEADER, claims("accounts", "customers", NOW, NOW + 30));
        String[] p = good.split("\\.");
        String forged = p[0] + "." + Base64.getUrlEncoder().withoutPadding().encodeToString(
                claims("accounts", "customers", NOW, NOW + 30).replace(SUB, DEV).getBytes(StandardCharsets.UTF_8)) + "." + p[2];
        assertThrows(TicketVerifier.InvalidTicket.class, () -> verifier.verify(forged, "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () -> verifier.verify(null, "customers", NOW));
        assertThrows(TicketVerifier.InvalidTicket.class, () -> verifier.verify("a.b", "customers", NOW));
    }
}
