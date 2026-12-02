# Keycloak with the Accounts login-ticket authenticator and both realms baked in.
FROM maven:3.9-eclipse-temurin-21 AS extension
WORKDIR /src
COPY login-ticket/pom.xml ./
RUN mvn -q -B dependency:go-offline
COPY login-ticket/src ./src
RUN mvn -q -B package

FROM quay.io/keycloak/keycloak:26.4.2 AS build
ENV KC_DB=postgres KC_HEALTH_ENABLED=true KC_METRICS_ENABLED=true
COPY --from=extension /src/target/keycloak-login-ticket.jar /opt/keycloak/providers/
RUN /opt/keycloak/bin/kc.sh build

FROM quay.io/keycloak/keycloak:26.4.2
COPY --from=build /opt/keycloak/ /opt/keycloak/
COPY realms/ /opt/keycloak/data/import/
COPY themes/ /opt/keycloak/themes/
ENTRYPOINT ["/opt/keycloak/bin/kc.sh"]
CMD ["start", "--optimized", "--import-realm"]
