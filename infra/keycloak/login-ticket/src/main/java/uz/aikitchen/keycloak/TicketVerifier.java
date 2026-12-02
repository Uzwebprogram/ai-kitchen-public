package uz.aikitchen.keycloak;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.Base64;
import java.util.regex.Pattern;

/**
 * Verifies a login ticket: a compact JWS (ES256) that the Accounts service signs
 * after it has checked a first factor (SMS code, Telegram signature, ...).
 * Pure Java, no Keycloak types, so it is unit-tested without a server.
 */
public final class TicketVerifier {

    public static final String TYPE = "login-ticket+jwt";
    private static final Pattern UUID = Pattern.compile("^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$");
    private static final Pattern METHOD = Pattern.compile("^[a-z_]{2,32}$");
    private static final ObjectMapper JSON = new ObjectMapper();

    public record Ticket(String subject, String jti, long expiresAt, String deviceId, String method) {}

    public static final class InvalidTicket extends Exception {
        public InvalidTicket(String reason) { super(reason); }
    }

    private final PublicKey key;
    private final String issuer;
    private final long maxLifetimeSeconds;
    private final long leewaySeconds;

    public TicketVerifier(PublicKey key, String issuer, long maxLifetimeSeconds, long leewaySeconds) {
        this.key = key;
        this.issuer = issuer;
        this.maxLifetimeSeconds = maxLifetimeSeconds;
        this.leewaySeconds = leewaySeconds;
    }

    /** Parses an SPKI public key given as PEM or bare base64 DER. */
    public static PublicKey parsePublicKey(String text) throws Exception {
        String b64 = text.replaceAll("-----(BEGIN|END) PUBLIC KEY-----", "").replaceAll("\\s", "");
        return KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(Base64.getDecoder().decode(b64)));
    }

    public Ticket verify(String compact, String audience, long nowSeconds) throws InvalidTicket {
        if (compact == null || compact.length() > 4096) throw new InvalidTicket("missing");
        String[] parts = compact.split("\\.", -1);
        if (parts.length != 3) throw new InvalidTicket("malformed");
        JsonNode header = decode(parts[0]);
        if (!"ES256".equals(header.path("alg").asText()) || !TYPE.equals(header.path("typ").asText())) {
            throw new InvalidTicket("header");
        }
        try {
            Signature sig = Signature.getInstance("SHA256withECDSAinP1363Format");
            sig.initVerify(key);
            sig.update((parts[0] + "." + parts[1]).getBytes(StandardCharsets.US_ASCII));
            if (!sig.verify(Base64.getUrlDecoder().decode(parts[2]))) throw new InvalidTicket("signature");
        } catch (InvalidTicket e) {
            throw e;
        } catch (Exception e) {
            throw new InvalidTicket("signature");
        }
        JsonNode c = decode(parts[1]);
        if (!issuer.equals(c.path("iss").asText())) throw new InvalidTicket("issuer");
        if (!audience.equals(c.path("aud").asText())) throw new InvalidTicket("audience");
        long iat = c.path("iat").asLong(-1), exp = c.path("exp").asLong(-1);
        if (iat < 0 || exp <= iat || exp - iat > maxLifetimeSeconds) throw new InvalidTicket("lifetime");
        if (iat > nowSeconds + leewaySeconds || exp <= nowSeconds - leewaySeconds) throw new InvalidTicket("expired");
        String sub = c.path("sub").asText(), jti = c.path("jti").asText(), device = c.path("device_id").asText();
        String method = c.path("amr").path(0).asText();
        if (!UUID.matcher(sub).matches() || !UUID.matcher(jti).matches() || !UUID.matcher(device).matches()) {
            throw new InvalidTicket("claims");
        }
        if (!METHOD.matcher(method).matches()) throw new InvalidTicket("amr");
        return new Ticket(sub, jti, exp, device, method);
    }

    private static JsonNode decode(String part) throws InvalidTicket {
        try {
            JsonNode node = JSON.readTree(Base64.getUrlDecoder().decode(part));
            if (node == null || !node.isObject()) throw new InvalidTicket("malformed");
            return node;
        } catch (InvalidTicket e) {
            throw e;
        } catch (Exception e) {
            throw new InvalidTicket("malformed");
        }
    }
}
