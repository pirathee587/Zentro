package com.zentro.e2e;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.time.Instant;
import java.util.Base64;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import java.util.jar.JarFile;
import java.util.stream.Stream;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.nio.charset.StandardCharsets;
import java.util.HexFormat;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.KafkaContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;
import org.testcontainers.utility.MountableFile;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.lifecycle.Startables;

/**
 * Cross-service known-gap coverage. All business HTTP calls go through the real API gateway.
 * Keycloak's admin API is used only to seed fixture users and simulate the documented manual role grant.
 */
@Testcontainers(disabledWithoutDocker = true)
@Execution(ExecutionMode.SAME_THREAD)
abstract class DisposableGatewayStack {
  private static Path runtimeDirectory;
  private static final Map<String, Path> runtimeJars = new HashMap<>();
  protected static final boolean PERF = Boolean.getBoolean("zentro.perf");
  protected static Process s3;
  protected static Process s4;
  protected static final ObjectMapper JSON = new ObjectMapper();
  protected static final HttpClient HTTP = HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
  protected static final String CLIENT_ID = "merchant-order-webhook-e2e";
  protected static final String CUSTOMER_CLIENT = CLIENT_ID + "-customer";
  protected static final String DISPATCHER_CLIENT = CLIENT_ID + "-dispatcher";
  protected static final String CUSTOMER_SECRET = "customer-" + UUID.randomUUID();
  protected static final String DISPATCHER_SECRET = "dispatcher-" + UUID.randomUUID();
  protected static final String ADMIN_USER = "e2e-admin";
  protected static final String ADMIN_PASSWORD = "e2e-admin-" + UUID.randomUUID();
  protected static final String PARCEL_SERVICE_SECRET = "e2e-parcel-" + UUID.randomUUID() + UUID.randomUUID();
  protected static final String GATEWAY_SERVICE_SECRET = "e2e-gateway-" + UUID.randomUUID() + UUID.randomUUID();
  protected static final String DISPATCH_SERVICE_SECRET = "e2e-dispatch-" + UUID.randomUUID() + UUID.randomUUID();
  protected static final String TRACKING_SERVICE_SECRET = "e2e-tracking-" + UUID.randomUUID() + UUID.randomUUID();
  protected static final String NOTIFICATION_SERVICE_SECRET = "e2e-notification-" + UUID.randomUUID() + UUID.randomUUID();
  protected static final String REALM = "zentro";
  protected static final Path MODULE = Path.of(System.getProperty("user.dir")).toAbsolutePath().normalize();
  protected static final Path REPO = MODULE.getParent().getParent();

  // One physical PostgreSQL container is a test-environment optimization only. Each service gets
  // a separate database and login, preserving the production database-per-service boundary.
  protected static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>(DockerImageName.parse("postgres:16-alpine"))
      .withDatabaseName("e2e_admin").withUsername("e2e_admin").withPassword("e2e-admin-only")
      .withCommand("postgres", "-c", "shared_preload_libraries=pg_stat_statements");
  protected static final KafkaContainer KAFKA = new KafkaContainer(DockerImageName.parse("confluentinc/cp-kafka:7.6.1"))
      .withEnv("KAFKA_HEAP_OPTS", "-Xms256m -Xmx512m")
      .withEnv("KAFKA_ZOOKEEPER_CONNECTION_TIMEOUT_MS", "60000")
      .withEnv("KAFKA_ZOOKEEPER_SESSION_TIMEOUT_MS", "60000")
      .withStartupAttempts(3)
      .withStartupTimeout(Duration.ofMinutes(2));
  protected static final GenericContainer<?> KEYCLOAK = new GenericContainer<>(DockerImageName.parse("quay.io/keycloak/keycloak:26.3.3"))
      .withExposedPorts(8080)
      .withEnv("KC_BOOTSTRAP_ADMIN_USERNAME", ADMIN_USER)
      .withEnv("KC_BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PASSWORD)
      .withEnv("JAVA_OPTS_APPEND", "-XX:ActiveProcessorCount=2 -Xms192m -Xmx384m")
      .withCopyFileToContainer(MountableFile.forHostPath(REPO.resolve("infra/keycloak/realm-export.json")),
          "/opt/keycloak/data/import/zentro-realm.json")
      .withCommand("start-dev", "--import-realm", "--http-enabled=true", "--hostname-strict=false")
      .waitingFor(Wait.forHttp("/realms/zentro/.well-known/openid-configuration").forStatusCode(200)
          .withStartupTimeout(Duration.ofMinutes(4)));
  private static final boolean KAFKA_STATUS = Boolean.getBoolean("zentro.e2e.kafkaStatus");
  private static final int HTTP_BASE = KAFKA_STATUS ? freePortBlock(30000, 6) : 18080;
  private static final int GRPC_BASE = KAFKA_STATUS ? freePortBlock(45000, 3) : 9081;
  protected static int fixturePort(int standard) { return HTTP_BASE + standard - 18080; }
  protected static int fixtureGrpcPort(int standard) { return GRPC_BASE + standard - 9081; }
  protected static String fixtureUrl(int standard) { return "http://127.0.0.1:" + fixturePort(standard); }
  private static int freePortBlock(int start, int count) {
    for (int first = start; first < start + 1000; first += count) {
      var sockets = new java.util.ArrayList<java.net.ServerSocket>();
      try {
        for (int i = 0; i < count; i++) sockets.add(new java.net.ServerSocket(first + i, 1, java.net.InetAddress.getLoopbackAddress()));
        return first;
      } catch (java.io.IOException occupied) { /* Try another isolated block. */ }
      finally { for (var socket : sockets) try { socket.close(); } catch (java.io.IOException ignored) { } }
    }
    throw new IllegalStateException("No free disposable fixture port block");
  }

  protected static Process s1;
  protected static Process s2;
  protected static Process s5;
  protected static Process gateway;
  protected static String issuer;
  private static MockWebServer jwksServer;
  private static String jwksUri;
  protected static String dispatcherToken;
  protected static String customerToken;
  protected static String customerId;
  protected static Map<String, String> parcelConfiguration;
  protected static String adminAccessToken;
  protected static Instant adminAccessTokenExpiresAt = Instant.EPOCH;

  @BeforeAll
  static void startStack() throws Exception {
    if (Boolean.getBoolean("zentro.e2e.statusSync")) {
      CourierTrackingSyncIT.startIsolatedStack();
      return;
    }
    if (Boolean.getBoolean("zentro.e2e.courierDashboard")) {
      CourierDashboardFlowIT.startDashboardStack();
      return;
    }
    // Fail before starting anything if another local stack occupies this fixture's ports.
    try (var p0 = new java.net.ServerSocket(fixturePort(18080), 1, java.net.InetAddress.getLoopbackAddress());
         var p1 = new java.net.ServerSocket(fixturePort(18081), 1, java.net.InetAddress.getLoopbackAddress());
         var p2 = new java.net.ServerSocket(fixturePort(18082), 1, java.net.InetAddress.getLoopbackAddress());
         var p3 = new java.net.ServerSocket(fixturePort(18083), 1, java.net.InetAddress.getLoopbackAddress());
         var p4 = new java.net.ServerSocket(fixturePort(18084), 1, java.net.InetAddress.getLoopbackAddress());
         var p5 = new java.net.ServerSocket(fixturePort(18085), 1, java.net.InetAddress.getLoopbackAddress())) { }
    try { Startables.deepStart(Stream.of(POSTGRES, KAFKA)).join(); }
    catch (RuntimeException failure) {
      try { java.nio.file.Files.writeString(MODULE.resolve("target/fixture-kafka-startup.log"), KAFKA.getLogs()); }
      catch (Exception unavailable) { /* Startup exception remains the primary diagnostic. */ }
      throw failure;
    }
    initializeDatabases();
    startKeycloak();
    issuer = keycloak() + "/realms/" + REALM;
    createTestClient();
    provisionProductionServiceClients();
    startJwksSnapshotServer();
    dispatcherToken = tokenForClient(DISPATCHER_CLIENT, DISPATCHER_SECRET);
    customerToken = tokenForClient(CUSTOMER_CLIENT, CUSTOMER_SECRET);
    startServices();
  }

  protected static void startKeycloak() {
    // A fresh instance has a new issuer/signing state, even if the old token has not expired.
    adminAccessToken = null;
    adminAccessTokenExpiresAt = Instant.EPOCH;
    KEYCLOAK.start();
  }

  /** Serve the live Keycloak realm signing keys locally so isolated JVMs do not depend on
   * Testcontainers' published-port proxy for every service's first JWT validation. */
  private static void startJwksSnapshotServer() throws Exception {
    var response = sendRaw("GET", issuer + "/protocol/openid-connect/certs", null, null,
        "application/json");
    if (response.statusCode() != 200 || response.body().isBlank()) {
      throw new IllegalStateException("Could not load the disposable Keycloak realm JWKS.");
    }
    if (jwksServer != null) jwksServer.shutdown();
    String jwks = response.body();
    jwksServer = new MockWebServer();
    jwksServer.setDispatcher(new Dispatcher() {
      @Override public MockResponse dispatch(RecordedRequest request) {
        if ("GET".equals(request.getMethod()) && "/jwks".equals(request.getPath())) {
          return new MockResponse().setResponseCode(200)
              .setHeader("Content-Type", "application/json")
              .setBody(jwks);
        }
        return new MockResponse().setResponseCode(404);
      }
    });
    jwksServer.start(java.net.InetAddress.getByName("127.0.0.1"), 0);
    jwksUri = jwksServer.url("/jwks").toString();
  }

  protected static String jwksUri() {
    if (jwksUri == null) throw new IllegalStateException("The disposable JWKS endpoint has not started.");
    return jwksUri;
  }

  @AfterAll
  static void stopStack() throws Exception {
    stop(gateway); stop(s5); stop(s4); stop(s3); stop(s2); stop(s1);
    if (jwksServer != null) {
      jwksServer.shutdown();
      jwksServer = null;
      jwksUri = null;
    }
    try {
      KEYCLOAK.stop(); KAFKA.stop(); POSTGRES.stop();
    } finally {
      for (Path jar : runtimeJars.values()) Files.deleteIfExists(jar);
      runtimeJars.clear();
      if (runtimeDirectory != null) {
        Files.deleteIfExists(runtimeDirectory);
        runtimeDirectory = null;
      }
    }
  }

  /** Test-fixture equivalent of a manual Keycloak admin action; production approval does not do this today. */
  protected static void simulateManualMerchantRoleAssignment(String userId) throws Exception {
    simulateRoleAssignment(adminToken(), userId, "MERCHANT");
  }

  protected static void simulateRoleAssignment(String admin, String userId, String roleName) throws Exception {
    JsonNode role = send("GET", keycloak() + "/admin/realms/zentro/roles/" + roleName, admin, null, 200);
    send("POST", keycloak() + "/admin/realms/zentro/users/" + userId + "/role-mappings/realm", admin,
        JSON.writeValueAsString(List.of(role)), 204);
  }

  protected static void startServices() throws Exception {
    String base = issuer;
    s1 = launch("identity-partner-service", fixturePort(18081), Map.of(
        "DB_URL", jdbcUrl("identity_db"), "DB_USER", "identity_user", "DB_PASSWORD", "identity-only",
        "JWT_ISSUER_URI", base, "JWT_JWKS_URI", jwksUri(), "JWT_AUDIENCE", "zentro-api",
        "GRPC_SERVER_ENABLED", "true", "GRPC_SERVER_PORT", Integer.toString(fixtureGrpcPort(9081)), "MANAGEMENT_HEALTH_MAIL_ENABLED", "false"));
    parcelConfiguration = Map.ofEntries(
        Map.entry("DB_URL", jdbcUrl("parcel_pricing_db")), Map.entry("DB_USER", "parcel_pricing_user"),
        Map.entry("DB_PASSWORD", "parcel-pricing-only"), Map.entry("JWT_ISSUER_URI", base),
        Map.entry("JWT_JWKS_URI", jwksUri()), Map.entry("JWT_AUDIENCE", "zentro-api"),
        Map.entry("IDENTITY_GRPC_HOST", "127.0.0.1"), Map.entry("IDENTITY_GRPC_PORT", Integer.toString(fixtureGrpcPort(9081))),
        Map.entry("SERVICE_TOKEN_URI", issuer + "/protocol/openid-connect/token"),
        Map.entry("SERVICE_CLIENT_ID", "zentro-parcel-service"), Map.entry("SERVICE_CLIENT_SECRET", PARCEL_SERVICE_SECRET),
        Map.entry("KAFKA_BOOTSTRAP_SERVERS", KAFKA.getBootstrapServers()),
        Map.entry("OUTBOX_PUBLISHER_ENABLED", "true"),
        Map.entry("ZENTRO_ASSIGNMENT_ELIGIBLE_STATUSES", "CREATED,PICKED_UP"),
        Map.entry("ZENTRO_ASSIGNMENT_DISPATCH_BASE_URL", fixtureUrl(18083)),
        Map.entry("GRPC_SERVER_PORT", Integer.toString(fixtureGrpcPort(9082))));
    s2 = launch("parcel-pricing-service", fixturePort(18082), parcelConfiguration);
    s5 = launch("notification-integration-service", fixturePort(18085), Map.ofEntries(
        Map.entry("DB_URL", jdbcUrl("notification_integration_db")), Map.entry("DB_USER", "notification_integration_user"), Map.entry("DB_PASSWORD", "notification-integration-only"),
        Map.entry("JWT_ISSUER_URI", base), Map.entry("JWT_JWKS_URI", jwksUri()), Map.entry("JWT_AUDIENCE", "zentro-api"),
        Map.entry("IDENTITY_GRPC_HOST", "127.0.0.1"), Map.entry("IDENTITY_GRPC_PORT", Integer.toString(fixtureGrpcPort(9081))),
        Map.entry("SERVICE_TOKEN_URI", issuer + "/protocol/openid-connect/token"),
        Map.entry("SERVICE_CLIENT_ID", "zentro-notification-service"), Map.entry("SERVICE_CLIENT_SECRET", NOTIFICATION_SERVICE_SECRET),
        Map.entry("PARCEL_GRPC_HOST", "127.0.0.1"), Map.entry("PARCEL_GRPC_PORT", Integer.toString(fixtureGrpcPort(9082))),
        Map.entry("DISPATCH_GRPC_HOST", "127.0.0.1"), Map.entry("DISPATCH_GRPC_PORT", Integer.toString(fixtureGrpcPort(9083))),
        Map.entry("KAFKA_BOOTSTRAP_SERVERS", KAFKA.getBootstrapServers()),
        Map.entry("NOTIFICATIONS_CONSUMER_ENABLED", "true"),
        Map.entry("INBOX_CONSUMER_ENABLED", System.getProperty("zentro.e2e.privatePhoto", "false")),
        Map.entry("WEBHOOKS_ENABLED", "true"), Map.entry("WEBHOOKS_ALLOW_INSECURE_LOCAL", "true"),
        Map.entry("WEBHOOK_SECRET_KEY", Base64.getEncoder().encodeToString(new byte[32])), Map.entry("WEBHOOK_RETRY_POLL_MS", "100"),
        Map.entry("WEBHOOK_RETRY_BASE_DELAY_MS", "100"), Map.entry("WEBHOOK_RETRY_MAX_DELAY_MS", "500"), Map.entry("SERVER_PORT", "18085")));
    if (PERF) {
      s3 = launch("dispatch-courier-service", fixturePort(18083), Map.ofEntries(
          Map.entry("DB_URL", jdbcUrl("dispatch_courier_db")), Map.entry("DB_USER", "dispatch_user"), Map.entry("DB_PASSWORD", "dispatch-only"),
          Map.entry("JWT_ISSUER_URI", base), Map.entry("JWT_JWKS_URI", jwksUri()), Map.entry("JWT_AUDIENCE", "zentro-api"),
          Map.entry("IDENTITY_GRPC_HOST", "127.0.0.1"), Map.entry("IDENTITY_GRPC_PORT", Integer.toString(fixtureGrpcPort(9081))),
          Map.entry("POD_TOKEN_URI", issuer + "/protocol/openid-connect/token"), Map.entry("POD_CLIENT_ID", "zentro-dispatch-service"),
          Map.entry("POD_CLIENT_SECRET", DISPATCH_SERVICE_SECRET), Map.entry("POD_WORKER_ENABLED", "false")));
      s4 = launch("tracking-reporting-service", fixturePort(18084), Map.of(
          "DB_URL", jdbcUrl("tracking_reporting_db"), "DB_USER", "tracking_user", "DB_PASSWORD", "tracking-only",
          "JWT_ISSUER_URI", base, "JWT_JWKS_URI", jwksUri(), "JWT_AUDIENCE", "zentro-api",
          "KAFKA_BOOTSTRAP_SERVERS", KAFKA.getBootstrapServers(), "KAFKA_CONSUMER_ENABLED", "true"));
    }
    gateway = launch("api-gateway", fixturePort(18080), Map.ofEntries(
        Map.entry("GATEWAY_PORT", Integer.toString(fixturePort(18080))), Map.entry("S1_URI", fixtureUrl(18081)), Map.entry("S2_URI", fixtureUrl(18082)),
        Map.entry("S5_URI", fixtureUrl(18085)), Map.entry("JWT_ISSUER_URI", base),
        Map.entry("JWT_JWKS_URI", jwksUri()), Map.entry("JWT_AUDIENCE", "zentro-api"),
        Map.entry("IDENTITY_GRPC_HOST", "127.0.0.1"), Map.entry("IDENTITY_GRPC_PORT", Integer.toString(fixtureGrpcPort(9081))),
        Map.entry("SERVICE_TOKEN_URI", issuer + "/protocol/openid-connect/token"),
        Map.entry("SERVICE_CLIENT_ID", "zentro-gateway-service"), Map.entry("SERVICE_CLIENT_SECRET", GATEWAY_SERVICE_SECRET)));
  }

  protected static void restartParcel() throws Exception {
    stop(s2);
    s2 = launch("parcel-pricing-service", fixturePort(18082), parcelConfiguration);
  }

  protected static void provisionProductionServiceClients() throws Exception {
    ProcessBuilder provisioner = new ProcessBuilder(System.getProperty("zentro.e2e.python", "python3"),
        REPO.resolve("infra/keycloak/provision_service_clients.py").toString());
    provisioner.environment().put("KC_URL", keycloak());
    provisioner.environment().put("KC_REALM", REALM);
    provisioner.environment().put("KC_ADMIN_USERNAME", ADMIN_USER);
    provisioner.environment().put("KC_ADMIN_PASSWORD", ADMIN_PASSWORD);
    provisioner.environment().put("ZENTRO_PARCEL_SERVICE_CLIENT_SECRET", PARCEL_SERVICE_SECRET);
    provisioner.environment().put("ZENTRO_GATEWAY_SERVICE_CLIENT_SECRET", GATEWAY_SERVICE_SECRET);
    provisioner.environment().put("ZENTRO_DISPATCH_SERVICE_CLIENT_SECRET", DISPATCH_SERVICE_SECRET);
    provisioner.environment().put("ZENTRO_TRACKING_SERVICE_CLIENT_SECRET", TRACKING_SERVICE_SECRET);
    provisioner.environment().put("ZENTRO_NOTIFICATION_SERVICE_CLIENT_SECRET", NOTIFICATION_SERVICE_SECRET);
    Process process = provisioner.redirectErrorStream(true).start();
    if (!process.waitFor(45, TimeUnit.SECONDS)) {
      process.destroyForcibly();
      throw new IllegalStateException("Keycloak service-client provisioning timed out.");
    }
    String output = new String(process.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
    if (process.exitValue() != 0) throw new IllegalStateException("Keycloak service-client provisioning failed: " + output);
    System.out.print(output);
  }

  private static void assertFixtureDestinations(Map<String, String> properties) {
    var localHosts = java.util.Set.of("localhost", "127.0.0.1", "::1", "[::1]");
    for (var entry : properties.entrySet()) {
      String value = entry.getValue();
      if (value.startsWith("jdbc:")) {
        if (!value.startsWith("jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/"))
          throw new IllegalStateException("Service database is outside the disposable fixture");
      } else if (value.startsWith("http://") || value.startsWith("https://")) {
        String host = URI.create(value).getHost();
        if (!localHosts.contains(host))
          throw new IllegalStateException("Service destination is outside loopback: " + entry.getKey());
      }
      if (entry.getKey().endsWith("_GRPC_HOST") && !localHosts.contains(value))
        throw new IllegalStateException("Service gRPC destination is outside loopback: " + entry.getKey());
      if (entry.getKey().endsWith("KAFKA_BOOTSTRAP_SERVERS") && !value.equals(KAFKA.getBootstrapServers()))
        throw new IllegalStateException("Service broker is outside the disposable fixture");
    }
  }

  private static synchronized Path runtimeJar(String module) throws Exception {
    if (runtimeJars.containsKey(module)) return runtimeJars.get(module);
    Path source = MODULE.getParent().resolve(module + "/target/" + module + "-0.1.0-SNAPSHOT.jar");
    if (!Files.isRegularFile(source)) throw new IllegalStateException("Expected packaged service jar: " + source);
    if (runtimeDirectory == null) runtimeDirectory = Files.createTempDirectory("zentro-gateway-jars-");
    Path snapshot = runtimeDirectory.resolve(source.getFileName());
    try {
      Files.copy(source, snapshot);
      try (var archive = new JarFile(snapshot.toFile())) {
        if (archive.getManifest() == null || archive.getManifest().getMainAttributes().getValue("Start-Class") == null) {
          throw new IllegalStateException("Expected an executable Spring Boot archive for " + module);
        }
      }
    } catch (Exception failure) {
      Files.deleteIfExists(snapshot);
      throw failure;
    }
    runtimeJars.put(module, snapshot);
    return snapshot;
  }

  protected static Process launch(String module, int port, Map<String, String> properties) throws Exception {
    assertFixtureDestinations(properties);
    // Spring Boot reads nested libraries lazily. A concurrent Maven package can rewrite target JARs.
    Path jar = runtimeJar(module);
    ProcessBuilder builder = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
        "-XX:ActiveProcessorCount=2", "-Xms96m", "-Xmx256m", "-Xlog:gc:file=" + MODULE.resolve("target/gc-" + module + ".log"), "-jar", jar.toString());
    // Do not inherit Spring options, credentials, proxies or service destinations from the host.
    builder.environment().keySet().removeIf(key -> !java.util.Set.of(
        "SYSTEMROOT", "WINDIR", "TMP", "TEMP", "PATH", "HOME", "USERPROFILE", "LANG").contains(key.toUpperCase(java.util.Locale.ROOT)));
    builder.environment().putAll(properties);
    builder.environment().put("SPRING_CONFIG_IMPORT", "");
    builder.environment().put("KEYCLOAK_ADMIN_URL", keycloak());
    builder.environment().put("KC_BOOTSTRAP_ADMIN_USERNAME", ADMIN_USER);
    builder.environment().put("KC_BOOTSTRAP_ADMIN_PASSWORD", ADMIN_PASSWORD);
    builder.environment().put("SMTP_HOST", "127.0.0.1");
    builder.environment().put("SMTP_PORT", "9");
    builder.environment().put("SMTP_USER", "");
    builder.environment().put("SMTP_PASSWORD", "");
    builder.environment().put("SERVER_ADDRESS", "127.0.0.1");
    if (module.equals("dispatch-courier-service")) {
      // S3 Flyway is off by default (shared Supabase safety). Enable it only for this disposable Testcontainers database.
      String dbUrl = properties.getOrDefault("DB_URL", "");
      if (!dbUrl.startsWith("jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/"))
        throw new IllegalStateException("Refusing to enable S3 Flyway for a non-disposable database");
      builder.environment().put("SPRING_FLYWAY_ENABLED", "true");
      builder.environment().put("SPRING_FLYWAY_VALIDATE_ON_MIGRATE", "true");
    }
    if (PERF && module.equals("api-gateway")) {
      builder.environment().put("S3_URI", fixtureUrl(18083));
      builder.environment().put("S4_URI", fixtureUrl(18084));
      // Fixture-only rate-limit budget; committed production defaults remain untouched.
      builder.environment().put("RATE_LIMIT_TRACKING_PER_MINUTE", "100000");
      builder.environment().put("RATE_LIMIT_DEFAULT_PER_MINUTE", "100000");
    }
    builder.environment().put("SERVER_PORT", Integer.toString(port));
    builder.directory(MODULE.resolve("target").toFile());
    Process process = builder.redirectErrorStream(true)
        .redirectOutput(MODULE.resolve("target/e2e-" + module + ".log").toFile()).start();
    try {
      Awaitility.await().atMost(Duration.ofMinutes(2)).pollInterval(Duration.ofMillis(250)).until(() -> {
      if (!process.isAlive()) throw new IllegalStateException(module + " exited during startup");
      try { return HTTP.send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/actuator/health/liveness")).timeout(Duration.ofSeconds(3)).GET().build(),
          HttpResponse.BodyHandlers.discarding()).statusCode() == 200; }
      catch (Exception ignored) { return false; }
      });
    } catch (RuntimeException failure) { stop(process); throw failure; }
    return process;
  }

  protected static void createTestClient() throws Exception {
    customerId = createServiceClient(CUSTOMER_CLIENT, CUSTOMER_SECRET, "CUSTOMER");
    createServiceClient(DISPATCHER_CLIENT, DISPATCHER_SECRET, "DISPATCHER");
  }

  protected static String createServiceClient(String clientId, String secret, String role) throws Exception {
    String admin = adminToken();
    HttpResponse<String> response = adminCall("POST", "/admin/realms/zentro/clients",
        "{\"clientId\":\"" + clientId + "\",\"enabled\":true,\"protocol\":\"openid-connect\",\"publicClient\":false,\"secret\":\"" + secret + "\",\"serviceAccountsEnabled\":true,\"directAccessGrantsEnabled\":false,\"standardFlowEnabled\":false}");
    assertThat(response.statusCode()).isEqualTo(201);
    JsonNode clients = send("GET", keycloak() + "/admin/realms/zentro/clients?clientId=" + clientId, admin, null, 200);
    String internalId = clients.get(0).path("id").asText();
    if (role.equals("DISPATCHER")) {
      send("POST", keycloak() + "/admin/realms/zentro/clients/" + internalId + "/protocol-mappers/models", admin,
          "{\"name\":\"Fixture dispatch permissions\",\"protocol\":\"openid-connect\",\"protocolMapper\":\"oidc-hardcoded-claim-mapper\",\"config\":{\"claim.name\":\"permissions\",\"claim.value\":\"[\\\"DISPATCH_VIEW\\\",\\\"DISPATCH_ASSIGN\\\"]\",\"jsonType.label\":\"JSON\",\"access.token.claim\":\"true\"}}", 201);
    }
    send("POST", keycloak() + "/admin/realms/zentro/clients/" + internalId + "/protocol-mappers/models", admin,
        "{\"name\":\"E2E audience\",\"protocol\":\"openid-connect\",\"protocolMapper\":\"oidc-audience-mapper\",\"consentRequired\":false,\"config\":{\"included.custom.audience\":\"zentro-api\",\"id.token.claim\":\"false\",\"access.token.claim\":\"true\"}}", 201);
    JsonNode account = send("GET", keycloak() + "/admin/realms/zentro/clients/" + internalId + "/service-account-user", admin, null, 200);
    String id = account.path("id").asText();
    simulateRoleAssignment(admin, id, role);
    return id;
  }

  protected static synchronized String adminToken() throws Exception {
    if (adminAccessToken != null && Instant.now().isBefore(adminAccessTokenExpiresAt)) return adminAccessToken;
    String form = "grant_type=password&client_id=admin-cli&username=" + encode(ADMIN_USER)
        + "&password=" + encode(ADMIN_PASSWORD);
    JsonNode token = JSON.readTree(send("POST", keycloak() + "/realms/master/protocol/openid-connect/token", null, form, 200,
        "application/x-www-form-urlencoded").body());
    adminAccessToken = token.path("access_token").asText();
    adminAccessTokenExpiresAt = Instant.now().plusSeconds(token.path("expires_in").asLong(60) - 5);
    return adminAccessToken;
  }

  protected static String tokenForClient(String clientId, String secret) throws Exception {
    String form = "grant_type=client_credentials&client_id=" + encode(clientId) + "&client_secret=" + encode(secret);
    return JSON.readTree(send("POST", keycloak() + "/realms/zentro/protocol/openid-connect/token", null, form, 200,
        "application/x-www-form-urlencoded").body()).path("access_token").asText();
  }

  protected static List<String> realmRoles(String token) throws Exception {
    JsonNode payload = JSON.readTree(Base64.getUrlDecoder().decode(token.split("\\.")[1]));
    return JSON.convertValue(payload.path("realm_access").path("roles"), JSON.getTypeFactory().constructCollectionType(List.class, String.class));
  }

  protected static HttpResponse<String> call(String method, String path, String token, String body) throws Exception {
    return sendRaw(method, fixtureUrl(18080) + path, token, body);
  }

  protected static HttpResponse<String> callWithApiKey(String method, String path, String apiKey, String body) throws Exception {
    HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(fixtureUrl(18080) + path))
        .timeout(Duration.ofSeconds(30))
        .header("Content-Type", "application/json")
        .header("X-API-Key", apiKey);
    builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    return HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
  }

  protected static String orderBody() {
    return "{\"externalOrderRef\":\"e2e-" + UUID.randomUUID() + "\",\"sender\":{\"name\":\"Sender\",\"phone\":\"+94771234567\",\"address\":\"1 Long Road\",\"city\":\"Colombo\"},\"recipient\":{\"name\":\"Recipient\",\"phone\":\"+94771234568\",\"address\":\"2 Long Road\",\"city\":\"Colombo\"},\"parcel\":{\"weightKg\":1,\"category\":\"GENERAL\",\"description\":\"Test parcel\"},\"destinationType\":\"OTHER_DISTRICT\",\"isExpress\":false}";
  }

  protected static String hmac(String secret, String timestamp, String body) throws Exception {
    Mac mac = Mac.getInstance("HmacSHA256");
    mac.init(new SecretKeySpec(secret.getBytes(StandardCharsets.UTF_8), "HmacSHA256"));
    byte[] digest = mac.doFinal((timestamp + "." + body).getBytes(StandardCharsets.UTF_8));
    return "sha256=" + HexFormat.of().formatHex(digest);
  }

  protected static String encode(String value) { return URLEncoder.encode(value, StandardCharsets.UTF_8); }

  protected static HttpResponse<String> adminCall(String method, String path, String body) throws Exception {
    return sendRaw(method, keycloak() + path, adminToken(), body);
  }

  protected static JsonNode send(String method, String uri, String token, String body, int expected) throws Exception {
    HttpResponse<String> response = send(method, uri, token, body, expected, "application/json");
    return response.body().isBlank() ? JSON.createObjectNode() : JSON.readTree(response.body());
  }

  protected static HttpResponse<String> send(String method, String uri, String token, String body, int expected, String contentType) throws Exception {
    HttpResponse<String> response = sendRaw(method, uri, token, body, contentType);
    assertThat(response.statusCode()).as("%s %s", method, uri).isEqualTo(expected);
    return response;
  }

  protected static HttpResponse<String> sendRaw(String method, String uri, String token, String body) throws Exception {
    return sendRaw(method, uri, token, body, "application/json");
  }

  protected static HttpResponse<String> sendRaw(String method, String uri, String token, String body, String contentType) throws Exception {
    HttpRequest.Builder builder = HttpRequest.newBuilder(URI.create(uri)).timeout(Duration.ofSeconds(30))
        .header("Content-Type", contentType);
    if (token != null) builder.header("Authorization", "Bearer " + token);
    builder.method(method, body == null ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(body));
    return HTTP.send(builder.build(), HttpResponse.BodyHandlers.ofString());
  }

  protected static String keycloak() { return "http://" + KEYCLOAK.getHost() + ":" + KEYCLOAK.getMappedPort(8080); }

  protected static String jdbcUrl(String database) {
    return "jdbc:postgresql://" + POSTGRES.getHost() + ":" + POSTGRES.getMappedPort(5432) + "/" + database;
  }

  protected static void initializeDatabases() throws Exception {
    createDatabase("identity_user", "identity-only", "identity_db");
    createDatabase("parcel_pricing_user", "parcel-pricing-only", "parcel_pricing_db");
    createDatabase("notification_integration_user", "notification-integration-only", "notification_integration_db");
    if (PERF) {
      createDatabase("dispatch_user", "dispatch-only", "dispatch_courier_db");
      createDatabase("tracking_user", "tracking-only", "tracking_reporting_db");
    }
  }

  protected static void createDatabase(String user, String password, String database) throws Exception {
    assertThat(POSTGRES.execInContainer("psql", "-U", "e2e_admin", "-d", "e2e_admin", "-c",
        "CREATE USER " + user + " WITH PASSWORD '" + password + "'").getExitCode()).isZero();
    assertThat(POSTGRES.execInContainer("createdb", "-U", "e2e_admin", "-O", user, database).getExitCode()).isZero();
    if (PERF) assertThat(POSTGRES.execInContainer("psql", "-U", "e2e_admin", "-d", database, "-c",
        "CREATE EXTENSION pg_stat_statements").getExitCode()).isZero();
  }

  protected static void stop(Process process) {
    if (process != null && process.isAlive()) {
      process.destroy();
      try { if (!process.waitFor(5, TimeUnit.SECONDS)) process.destroyForcibly(); }
      catch (InterruptedException interrupted) { Thread.currentThread().interrupt(); process.destroyForcibly(); }
    }
  }
}
