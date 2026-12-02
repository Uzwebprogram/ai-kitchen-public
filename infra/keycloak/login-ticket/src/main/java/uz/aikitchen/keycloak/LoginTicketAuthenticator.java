package uz.aikitchen.keycloak;

import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import org.jboss.logging.Logger;
import org.keycloak.authentication.AuthenticationFlowContext;
import org.keycloak.authentication.AuthenticationFlowError;
import org.keycloak.authentication.Authenticator;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;

import java.util.Map;

/**
 * Direct-grant step: accepts a one-time login ticket from Accounts instead of a password.
 * The ticket's subject is the Accounts account_id and becomes the Keycloak user id (token "sub").
 */
public final class LoginTicketAuthenticator implements Authenticator {

    static final String PARAM = "login_ticket";
    private static final Logger LOG = Logger.getLogger(LoginTicketAuthenticator.class);

    private final TicketVerifier verifier;

    LoginTicketAuthenticator(TicketVerifier verifier) {
        this.verifier = verifier;
    }

    @Override
    public void authenticate(AuthenticationFlowContext context) {
        if (verifier == null) {
            fail(context, AuthenticationFlowError.INTERNAL_ERROR, "not_configured");
            return;
        }
        RealmModel realm = context.getRealm();
        KeycloakSession session = context.getSession();
        String raw = context.getHttpRequest().getDecodedFormParameters().getFirst(PARAM);
        long now = System.currentTimeMillis() / 1000;
        TicketVerifier.Ticket ticket;
        try {
            ticket = verifier.verify(raw, realm.getName(), now);
        } catch (TicketVerifier.InvalidTicket e) {
            LOG.debugf("login ticket rejected: %s", e.getMessage());
            fail(context, AuthenticationFlowError.INVALID_CREDENTIALS, "ticket_" + e.getMessage());
            return;
        }
        // One-time use across the whole cluster; kept until the ticket would expire anyway.
        long ttl = Math.max(1, ticket.expiresAt() - now + 60);
        if (!session.singleUseObjects().putIfAbsent("login-ticket:" + realm.getId() + ":" + ticket.jti(), ttl)) {
            fail(context, AuthenticationFlowError.INVALID_CREDENTIALS, "ticket_replayed");
            return;
        }
        UserModel user = session.users().getUserById(realm, ticket.subject());
        if (user == null) {
            user = session.users().addUser(realm, ticket.subject(), ticket.subject(), true, false);
            user.setEnabled(true);
        }
        if (!user.isEnabled()) {
            fail(context, AuthenticationFlowError.USER_DISABLED, "user_disabled");
            return;
        }
        context.getAuthenticationSession().setUserSessionNote("device_id", ticket.deviceId());
        context.getAuthenticationSession().setUserSessionNote("login_method", ticket.method());
        context.setUser(user);
        context.success();
    }

    private static void fail(AuthenticationFlowContext context, AuthenticationFlowError error, String reason) {
        context.getEvent().detail("reason", reason);
        Response response = Response.status(error == AuthenticationFlowError.INTERNAL_ERROR ? 500 : 401)
                .entity(Map.of("error", "invalid_grant", "error_description", "Invalid login ticket"))
                .type(MediaType.APPLICATION_JSON_TYPE)
                .build();
        context.failure(error, response);
    }

    @Override public void action(AuthenticationFlowContext context) { }
    @Override public boolean requiresUser() { return false; }
    @Override public boolean configuredFor(KeycloakSession session, RealmModel realm, UserModel user) { return true; }
    @Override public void setRequiredActions(KeycloakSession session, RealmModel realm, UserModel user) { }
    @Override public void close() { }
}
