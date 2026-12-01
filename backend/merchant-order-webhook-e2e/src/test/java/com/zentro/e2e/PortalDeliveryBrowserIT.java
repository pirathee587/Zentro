package com.zentro.e2e;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.node.ObjectNode;
import java.net.InetAddress;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

@EnabledIfSystemProperty(named = "zentro.e2e.portalBrowser", matches = "true")
class PortalDeliveryBrowserIT extends BackendAcceptanceStack {
  private static final String ORIGIN = "http://localhost:5173";
  private static final String ADMIN = "/admin/realms/zentro";

  @Test void browserCompletesMerchantDelivery() throws Exception {
    assertThat(photoStorage).as("enable the isolated photo fixture").isNotNull();
    var realm = (ObjectNode) send("GET", keycloak() + ADMIN, adminToken(), null, 200);
    realm.put("verifyEmail", false).put("loginTheme", "keycloak");
    send("PUT", keycloak() + ADMIN, adminToken(), realm.toString(), 204);
    var client = (ObjectNode) send("GET", keycloak() + ADMIN + "/clients?clientId=zentro-web", adminToken(), null, 200).get(0);
    client.put("directAccessGrantsEnabled", true);
    client.putArray("redirectUris").add(ORIGIN + "/*");
    client.putArray("webOrigins").add(ORIGIN);
    ((ObjectNode) client.path("attributes")).put("post.logout.redirect.uris", ORIGIN + "/*");
    send("PUT", keycloak() + ADMIN + "/clients/" + client.path("id").asText(), adminToken(), client.toString(), 204);
    send("POST", keycloak() + ADMIN + "/clients/" + client.path("id").asText() + "/protocol-mappers/models",
        adminToken(), JSON.writeValueAsString(Map.of("name", "isolated dispatch permissions",
            "protocol", "openid-connect", "protocolMapper", "oidc-hardcoded-claim-mapper", "config",
            Map.of("claim.name", "permissions", "claim.value", "[\"DISPATCH_VIEW\",\"DISPATCH_ASSIGN\"]",
                "jsonType.label", "JSON", "access.token.claim", "true"))), 201);

    String suffix = UUID.randomUUID().toString().substring(0, 8);
    String password = UUID.randomUUID().toString();
    String customer = "customer-" + suffix + "@example.test";
    String merchant = "merchant-" + suffix + "@example.test";
    String courier = "courier-" + suffix + "@example.test";
    String dispatcher = "dispatcher-" + suffix + "@example.test";
    provision(customer, password, "CUSTOMER");
    String merchantSubject = provision(merchant, password, "CUSTOMER");
    provision(courier, password, "COURIER");
    provision(dispatcher, password, "DISPATCHER");
    String merchantToken = userToken(merchant, password);
    var application = call("POST", "/api/v1/merchants", merchantToken, JSON.writeValueAsString(Map.of(
        "businessName", "Browser fixture", "businessRegNo", suffix, "contactPhone", "+94773333333")));
    assertThat(application.statusCode()).isIn(200, 201);
    var approval = call("PATCH", "/api/v1/admin/merchants/" + JSON.readTree(application.body()).path("id").asText(),
        dispatcherToken, "{\"decision\":\"APPROVED\"}");
    assertThat(approval.statusCode()).isEqualTo(200);
    simulateManualMerchantRoleAssignment(merchantSubject);
    merchantToken = userToken(merchant, password);

    try (var receiver = new MockWebServer()) {
      receiver.setDispatcher(new Dispatcher() {
        @Override public MockResponse dispatch(RecordedRequest request) {
          return new MockResponse().setResponseCode(200);
        }
      });
      receiver.start(InetAddress.getLoopbackAddress(), 0);
      var booking = call("POST", "/api/v1/merchant/orders", merchantToken, orderBody());
      assertThat(booking.statusCode()).isEqualTo(201);
      var parcel = JSON.readTree(booking.body());
      var browser = new ProcessBuilder("node", "tests/status-sync/verify-portal-delivery.mjs")
          .directory(REPO.resolve("frontend/zentro-web").toFile()).inheritIO();
      browser.environment().putAll(Map.ofEntries(
          Map.entry("ZENTRO_BROWSER_GATEWAY", fixtureUrl(18080)), Map.entry("ZENTRO_BROWSER_KEYCLOAK", keycloak()),
          Map.entry("ZENTRO_BROWSER_STORAGE", photoStorage.origin()), Map.entry("ZENTRO_BROWSER_CUSTOMER", customer),
          Map.entry("ZENTRO_BROWSER_MERCHANT", merchant),
          Map.entry("ZENTRO_BROWSER_COURIER", courier), Map.entry("ZENTRO_BROWSER_DISPATCHER", dispatcher),
          Map.entry("ZENTRO_BROWSER_PASSWORD", password), Map.entry("ZENTRO_BROWSER_PARCEL", parcel.path("id").asText()),
          Map.entry("ZENTRO_BROWSER_TRACKING", parcel.path("trackingRef").asText()),
          Map.entry("ZENTRO_BROWSER_RECEIVER", receiver.url("/events").toString())));
      var process = browser.start();
      try {
        assertThat(process.waitFor(8, TimeUnit.MINUTES)).as("browser demonstration timed out").isTrue();
        if (process.exitValue() != 0) dumpNotificationDiagnostics();
        assertThat(process.exitValue()).isZero();
      } finally {
        if (process.isAlive()) process.destroyForcibly();
      }
    }
  }

  private void dumpNotificationDiagnostics() {
    try (var db = java.sql.DriverManager.getConnection(jdbcUrl("dispatch_courier_db"), "dispatch_user", "dispatch-only");
         var st = db.createStatement();
         var rs = st.executeQuery("SELECT event_type, published_at, attempts, last_error, payload::text FROM dispatch.outbox_event ORDER BY occurred_at")) {
      while (rs.next()) {
        System.err.println("OUTBOX: type=" + rs.getString(1) + " pub=" + rs.getString(2) + " att=" + rs.getInt(3)
            + " err=" + rs.getString(4) + " payload=" + rs.getString(5));
      }
    } catch (Exception ex) {
      System.err.println("OUTBOX_DUMP_ERR: " + ex);
    }
    try (var db = java.sql.DriverManager.getConnection(jdbcUrl("notification_integration_db"), "notification_integration_user", "notification-integration-only");
         var st = db.createStatement();
         var rs = st.executeQuery("SELECT portal, type, title, recipient_subject, occurred_at FROM notification.inbox ORDER BY occurred_at")) {
      while (rs.next()) {
        System.err.println("INBOX: portal=" + rs.getString(1) + " type=" + rs.getString(2) + " title=" + rs.getString(3)
            + " sub=" + rs.getString(4) + " at=" + rs.getString(5));
      }
    } catch (Exception ex) {
      System.err.println("INBOX_DUMP_ERR: " + ex);
    }
  }

  private String provision(String user, String password, String role) throws Exception {
    var created = send("POST", keycloak() + ADMIN + "/users", adminToken(), JSON.writeValueAsString(Map.of(
        "username", user, "firstName", "Browser", "lastName", role, "email", user,
        "enabled", true, "emailVerified", true, "credentials",
        java.util.List.of(Map.of("type", "password", "value", password, "temporary", false)))), 201, "application/json");
    String subject = created.headers().firstValue("Location")
        .map(location -> location.substring(location.lastIndexOf('/') + 1))
        .filter(id -> !id.isBlank())
        .orElseGet(() -> {
          try {
            var users = send("GET", keycloak() + ADMIN + "/users?username=" + encode(user), adminToken(), null, 200);
            if (users.isArray()) {
              for (var entry : users) {
                if (user.equals(entry.path("username").asText())) return entry.path("id").asText();
              }
            }
          } catch (Exception failure) {
            throw new IllegalStateException("Could not resolve provisioned Keycloak user " + user, failure);
          }
          throw new IllegalStateException("Provisioned Keycloak user was not returned: " + user);
        });
    simulateRoleAssignment(adminToken(), subject, role);
    return subject;
  }

  private String userToken(String user, String password) throws Exception {
    var response = sendRaw("POST", issuer + "/protocol/openid-connect/token", null,
        "grant_type=password&client_id=zentro-web&username=" + encode(user) + "&password=" + encode(password),
        "application/x-www-form-urlencoded");
    assertThat(response.statusCode()).as("isolated fixture user token").isEqualTo(200);
    return JSON.readTree(response.body()).path("access_token").asText();
  }
}
