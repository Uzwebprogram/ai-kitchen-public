package uz.aikitchen.keycloak;

import org.jboss.logging.Logger;
import org.keycloak.Config;
import org.keycloak.authentication.Authenticator;
import org.keycloak.authentication.AuthenticatorFactory;
import org.keycloak.models.AuthenticationExecutionModel;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;
import org.keycloak.provider.ProviderConfigProperty;

import java.util.List;

/**
 * Configured from server options, not from the realm, so the public key comes from the
 * environment (OpenBao later):
 *   KC_SPI_AUTHENTICATOR__ACCOUNTS_LOGIN_TICKET__PUBLIC_KEY   SPKI, PEM or base64 (required)
 *   KC_SPI_AUTHENTICATOR__ACCOUNTS_LOGIN_TICKET__ISSUER       default "accounts"
 *   KC_SPI_AUTHENTICATOR__ACCOUNTS_LOGIN_TICKET__MAX_LIFETIME seconds, default 60
 */
public final class LoginTicketAuthenticatorFactory implements AuthenticatorFactory {

    public static final String ID = "accounts-login-ticket";
    private static final Logger LOG = Logger.getLogger(LoginTicketAuthenticatorFactory.class);
    private static final AuthenticationExecutionModel.Requirement[] CHOICES = {
            AuthenticationExecutionModel.Requirement.REQUIRED,
            AuthenticationExecutionModel.Requirement.DISABLED
    };

    private TicketVerifier verifier;

    @Override
    public void init(Config.Scope config) {
        String key = config.get("public-key");
        if (key == null || key.isBlank()) {
            LOG.warn("accounts-login-ticket: no public-key configured; every ticket will be rejected");
            return;
        }
        try {
            verifier = new TicketVerifier(
                    TicketVerifier.parsePublicKey(key),
                    config.get("issuer", "accounts"),
                    config.getLong("max-lifetime", 60L),
                    5);
        } catch (Exception e) {
            throw new IllegalStateException("accounts-login-ticket: invalid public-key", e);
        }
    }

    @Override public Authenticator create(KeycloakSession session) { return new LoginTicketAuthenticator(verifier); }
    @Override public String getId() { return ID; }
    @Override public String getDisplayType() { return "Accounts login ticket"; }
    @Override public String getReferenceCategory() { return "login-ticket"; }
    @Override public boolean isConfigurable() { return false; }
    @Override public AuthenticationExecutionModel.Requirement[] getRequirementChoices() { return CHOICES; }
    @Override public boolean isUserSetupAllowed() { return false; }
    @Override public String getHelpText() { return "Accepts a one-time ES256 ticket signed by the Accounts service."; }
    @Override public List<ProviderConfigProperty> getConfigProperties() { return List.of(); }
    @Override public void postInit(KeycloakSessionFactory factory) { }
    @Override public void close() { }
}
