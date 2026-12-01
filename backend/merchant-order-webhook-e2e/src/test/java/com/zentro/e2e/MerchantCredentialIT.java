package com.zentro.e2e;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import java.net.http.HttpResponse;
import java.util.UUID;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.parallel.Execution;
import org.junit.jupiter.api.parallel.ExecutionMode;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * End-to-end integration tests for Merchant credentials, role enforcement, and cross-merchant isolation (G19).
 *
 * <p>Verifies that:
 * <ul>
 *   <li>Bearer JWT is required; unauthenticated calls return 401.</li>
 *   <li>Non-MERCHANT roles (CUSTOMER, DISPATCHER) return 403.</li>
 *   <li>Approved active merchant credentials succeed.</li>
 *   <li>Cross-merchant isolation: a merchant cannot read another merchant's order (returns 404).</li>
 * </ul>
 */
@Testcontainers(disabledWithoutDocker = true)
@Execution(ExecutionMode.SAME_THREAD)
class MerchantCredentialIT extends DisposableGatewayStack {

  @Test
  @DisplayName("Unauthenticated request to merchant orders returns 401 Unauthorized")
  void unauthenticated_merchantOrders_returns401() throws Exception {
    HttpResponse<String> response = call("POST", "/api/v1/merchant/orders", null, orderBody());
    assertThat(response.statusCode()).isEqualTo(401);
  }

  @Test
  @DisplayName("Customer token lacks MERCHANT role and is denied with 403 Forbidden")
  void customerToken_merchantOrders_returns403() throws Exception {
    HttpResponse<String> response = call("POST", "/api/v1/merchant/orders", customerToken, orderBody());
    assertThat(response.statusCode()).isEqualTo(403);
  }

  @Test
  @DisplayName("Dispatcher token lacks MERCHANT role and is denied with 403 Forbidden")
  void dispatcherToken_merchantOrders_returns403() throws Exception {
    HttpResponse<String> response = call("POST", "/api/v1/merchant/orders", dispatcherToken, orderBody());
    assertThat(response.statusCode()).isEqualTo(403);
  }

  @Test
  @DisplayName("Unauthenticated request to merchant webhooks returns 401 Unauthorized")
  void unauthenticated_merchantWebhooks_returns401() throws Exception {
    HttpResponse<String> response = call("GET", "/api/v1/merchant/webhooks", null, null);
    assertThat(response.statusCode()).isEqualTo(401);
  }

  @Test
  @DisplayName("Approved merchant with MERCHANT role can create order and cross-merchant access returns 404")
  void approvedMerchant_orderCreationAndCrossMerchantIsolation() throws Exception {
    // 1. Register Merchant A
    String clientA = CLIENT_ID + "-merch-a-" + UUID.randomUUID();
    String secretA = "secret-a-" + UUID.randomUUID();
    String userAId = createServiceClient(clientA, secretA, "CUSTOMER");
    String tokenA = tokenForClient(clientA, secretA);

    HttpResponse<String> appliedA = call("POST", "/api/v1/merchants", tokenA,
        "{\"businessName\":\"Merchant A " + UUID.randomUUID()
            + "\",\"businessRegNo\":\"REG-A-" + UUID.randomUUID() + "\",\"contactPhone\":\"+94771111111\"}");
    assertThat(appliedA.statusCode()).isIn(200, 201);
    String appAId = JSON.readTree(appliedA.body()).path("id").asText();

    HttpResponse<String> approvalA = call("PATCH", "/api/v1/admin/merchants/" + appAId,
        dispatcherToken, "{\"decision\":\"APPROVED\"}");
    assertThat(approvalA.statusCode()).isEqualTo(200);

    simulateManualMerchantRoleAssignment(userAId);
    String merchantAToken = tokenForClient(clientA, secretA);
    assertThat(realmRoles(merchantAToken)).contains("MERCHANT");

    // 2. Register Merchant B
    String clientB = CLIENT_ID + "-merch-b-" + UUID.randomUUID();
    String secretB = "secret-b-" + UUID.randomUUID();
    String userBId = createServiceClient(clientB, secretB, "CUSTOMER");
    String tokenB = tokenForClient(clientB, secretB);

    HttpResponse<String> appliedB = call("POST", "/api/v1/merchants", tokenB,
        "{\"businessName\":\"Merchant B " + UUID.randomUUID()
            + "\",\"businessRegNo\":\"REG-B-" + UUID.randomUUID() + "\",\"contactPhone\":\"+94772222222\"}");
    assertThat(appliedB.statusCode()).isIn(200, 201);
    String appBId = JSON.readTree(appliedB.body()).path("id").asText();

    HttpResponse<String> approvalB = call("PATCH", "/api/v1/admin/merchants/" + appBId,
        dispatcherToken, "{\"decision\":\"APPROVED\"}");
    assertThat(approvalB.statusCode()).isEqualTo(200);

    simulateManualMerchantRoleAssignment(userBId);
    String merchantBToken = tokenForClient(clientB, secretB);
    assertThat(realmRoles(merchantBToken)).contains("MERCHANT");

    HttpResponse<String> issuedB = call("POST", "/api/v1/merchants/api-key", merchantBToken, null);
    assertThat(issuedB.statusCode()).isEqualTo(200);
    String apiKeyB = JSON.readTree(issuedB.body()).path("secret").asText();

    // 3. Merchant A creates an order
    HttpResponse<String> orderCreatedA = call("POST", "/api/v1/merchant/orders", merchantAToken, orderBody());
    assertThat(orderCreatedA.statusCode()).isEqualTo(201);
    JsonNode orderAJson = JSON.readTree(orderCreatedA.body());
    String orderAId = orderAJson.path("id").asText();
    assertThat(orderAId).isNotBlank();

    // API-key issuance remains JWT-authenticated; integration calls then use only X-API-Key.
    HttpResponse<String> issuedA = call("POST", "/api/v1/merchants/api-key", merchantAToken, null);
    assertThat(issuedA.statusCode()).isEqualTo(200);
    String apiKeyA = JSON.readTree(issuedA.body()).path("secret").asText();
    assertThat(apiKeyA.length()).isGreaterThan(16);

    HttpResponse<String> apiKeyOrder = callWithApiKey("POST", "/api/v1/merchant/orders", apiKeyA, orderBody());
    assertThat(apiKeyOrder.statusCode()).isEqualTo(201);
    JsonNode apiKeyOrderJson = JSON.readTree(apiKeyOrder.body());
    assertThat(apiKeyOrderJson.path("merchantId").asText()).isEqualTo(orderAJson.path("merchantId").asText());
    String apiKeyOrderId = apiKeyOrderJson.path("id").asText();
    HttpResponse<String> listByA = callWithApiKey("GET", "/api/v1/merchant/orders?limit=20", apiKeyA, null);
    assertThat(listByA.statusCode()).isEqualTo(200);
    assertThat(JSON.readTree(listByA.body()).findValuesAsText("id")).contains(apiKeyOrderId);

    HttpResponse<String> listByB = callWithApiKey("GET", "/api/v1/merchant/orders", apiKeyB, null);
    assertThat(listByB.statusCode()).isEqualTo(200);
    assertThat(JSON.readTree(listByB.body()).findValuesAsText("id")).doesNotContain(apiKeyOrderId);

    // 4. Merchant A can read their own order
    HttpResponse<String> readByA = call("GET", "/api/v1/merchant/orders/" + orderAId, merchantAToken, null);
    assertThat(readByA.statusCode()).isEqualTo(200);

    // 5. Merchant B CANNOT read Merchant A's order (returns 404 to prevent resource enumeration)
    HttpResponse<String> readByB = call("GET", "/api/v1/merchant/orders/" + orderAId, merchantBToken, null);
    assertThat(readByB.statusCode()).isEqualTo(404);

    // API keys reach collection GET/POST and owned order detail only; another merchant's key gets 404, other routes 401.
    HttpResponse<String> detailByKeyA = callWithApiKey("GET", "/api/v1/merchant/orders/" + apiKeyOrderId, apiKeyA, null);
    assertThat(detailByKeyA.statusCode()).isEqualTo(200);
    assertThat(JSON.readTree(detailByKeyA.body()).path("id").asText()).isEqualTo(apiKeyOrderId);
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders/" + apiKeyOrderId, apiKeyB, null).statusCode()).isEqualTo(404);
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders/summary", apiKeyA, null).statusCode()).isEqualTo(401);

    // Rotation invalidates the old key, and revocation is immediate.
    HttpResponse<String> rotatedA = call("POST", "/api/v1/merchants/api-key", merchantAToken, null);
    assertThat(rotatedA.statusCode()).isEqualTo(200);
    String rotatedKeyA = JSON.readTree(rotatedA.body()).path("secret").asText();
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders", apiKeyA, null).statusCode()).isEqualTo(401);
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders", rotatedKeyA, null).statusCode()).isEqualTo(200);
    assertThat(call("DELETE", "/api/v1/merchants/api-key", merchantAToken, null).statusCode()).isEqualTo(200);
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders", rotatedKeyA, null).statusCode()).isEqualTo(401);
    assertThat(callWithApiKey("GET", "/api/v1/merchant/orders", "synthetic-invalid-key", null).statusCode()).isEqualTo(401);
  }
}
