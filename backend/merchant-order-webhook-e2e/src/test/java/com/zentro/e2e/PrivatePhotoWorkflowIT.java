package com.zentro.e2e;

import static org.assertj.core.api.Assertions.assertThat;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.sql.DriverManager;
import java.time.Duration;
import java.util.Base64;
import java.util.UUID;
import java.util.concurrent.TimeUnit;
import okhttp3.mockwebserver.Dispatcher;
import okhttp3.mockwebserver.MockResponse;
import okhttp3.mockwebserver.MockWebServer;
import okhttp3.mockwebserver.RecordedRequest;
import org.awaitility.Awaitility;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfSystemProperty;

@EnabledIfSystemProperty(named = "zentro.e2e.privatePhoto", matches = "true")
class PrivatePhotoWorkflowIT extends BackendAcceptanceStack {
  private static final byte[] PNG = Base64.getDecoder().decode(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2L8AAAAASUVORK5CYII=");
  private static final String REVIEWS = "/api/v1/dispatch/proof-reviews";

  @Test
  void privatePhotoSurvivesFailureAndOnlyApprovedRevisionCompletes() throws Exception {
    String client = "photo-merchant-" + UUID.randomUUID();
    String secret = UUID.randomUUID().toString();
    String subject = createServiceClient(client, secret, "CUSTOMER");
    var application = call("POST", "/api/v1/merchants", tokenForClient(client, secret),
        "{\"businessName\":\"Synthetic photo merchant\",\"businessRegNo\":\"" + UUID.randomUUID()
            + "\",\"contactPhone\":\"+94773333333\"}");
    assertThat(application.statusCode()).isIn(200, 201);
    assertThat(call("PATCH", "/api/v1/admin/merchants/" + JSON.readTree(application.body()).path("id").asText(),
        dispatcherToken, "{\"decision\":\"APPROVED\"}").statusCode()).isEqualTo(200);
    simulateManualMerchantRoleAssignment(subject);
    String merchant = tokenForClient(client, secret);
    try (var receiver = new MockWebServer()) {
      receiver.setDispatcher(new Dispatcher() {
        @Override public MockResponse dispatch(RecordedRequest request) {
          return new MockResponse().setResponseCode(200);
        }
      });
      receiver.start(java.net.InetAddress.getLoopbackAddress(), 0);
      var hookBody = JSON.createObjectNode().put("url", receiver.url("/status").toString());
      var registration = call("POST", "/api/v1/merchant/webhooks", merchant, hookBody.toString());
      assertThat(registration.statusCode()).isEqualTo(201);
      String signingSecret = JSON.readTree(registration.body()).path("secret").asText();
      var verification = call("POST", "/api/v1/merchant/webhooks/test", merchant, null);
      assertThat(verification.statusCode()).isEqualTo(200);
      assertThat(JSON.readTree(verification.body()).path("verificationStatus").asText()).isEqualTo("VERIFIED");
      var testEvent = receiver.takeRequest(5, TimeUnit.SECONDS);
      assertThat(testEvent).isNotNull();
      String testBody = testEvent.getBody().readUtf8();
      assertThat(JSON.readTree(testBody).path("eventType").asText()).isEqualTo("webhook.test");
      assertThat(hmac(signingSecret, testEvent.getHeader("X-SwiftDrop-Timestamp"), testBody)
          .equals(testEvent.getHeader("X-SwiftDrop-Signature"))).isTrue();
      verifyPhotoAndFinance(merchant, receiver, signingSecret);
    }
  }

  private void verifyPhotoAndFinance(String merchant, MockWebServer receiver, String signingSecret) throws Exception {
    var booking = call("POST", "/api/v1/merchant/orders", merchant, orderBody());
    assertThat(booking.statusCode()).isEqualTo(201);
    String parcel = JSON.readTree(booking.body()).path("id").asText();
    String courier = createIsolatedRoleClient("photo-courier-" + UUID.randomUUID(), UUID.randomUUID().toString(), "COURIER");
    String profile = JSON.readTree(call("POST", "/api/v1/courier/profile/provision", courier, null).body()).path("id").asText();
    var assignment = call("POST", "/api/v1/dispatch/assignments", dispatcherToken,
        "{\"parcelId\":\"" + parcel + "\",\"courierId\":\"" + profile + "\"}");
    assertThat(assignment.statusCode()).as("isolated assignment: %s", assignment.body()).isEqualTo(201);
    String delivery = "/api/v1/courier/deliveries/" + parcel;
    assertThat(call("POST", delivery + "/accept", courier, null).statusCode()).isEqualTo(200);
    for (String status : new String[]{"PICKED_UP","IN_TRANSIT","OUT_FOR_DELIVERY"}) {
      assertThat(call("PATCH", delivery + "/status", courier, "{\"status\":\"" + status + "\"}").statusCode()).isEqualTo(200);
    }

    UUID key = UUID.randomUUID();
    var uploadFailure = upload(delivery, courier, key, "Original");
    // The gateway strips upstream error details and maps storage's 503 to a safe 502.
    assertThat(uploadFailure.statusCode()).isEqualTo(502);
    assertThat(JSON.readTree(uploadFailure.body()).path("title").asText()).isEqualTo("Bad Gateway");
    assertThat(call("GET", delivery + "/proof", courier, null).statusCode()).isEqualTo(404);
    assertThat(upload(delivery, courier, key, "Original").statusCode()).isEqualTo(201);
    assertThat(upload(delivery, courier, key, "Original").statusCode()).isEqualTo(200);

    var first = pendingReview(parcel);
    String review = REVIEWS + "/" + first.path("id").asText();
    assertThat(call("POST", review + "/complete", dispatcherToken, null).statusCode()).isEqualTo(409);
    assertThat(call("GET", review + "/photo-url", courier, null).statusCode()).isEqualTo(403);
    var preview = call("GET", review + "/photo-url", dispatcherToken, null);
    assertThat(preview.statusCode()).isEqualTo(200);
    String signed = JSON.readTree(preview.body()).path("url").asText();
    assertThat(signed).startsWith(photoStorage.origin() + "/");
    assertThat(sendRaw("GET", signed.split("\\?",2)[0], null, null).statusCode()).isEqualTo(401);
    assertThat(HTTP.send(HttpRequest.newBuilder(URI.create(signed)).GET().build(),
        HttpResponse.BodyHandlers.ofByteArray()).body()).isEqualTo(PNG);
    assertThat(call("POST", review + "/reject", dispatcherToken,
        "{\"version\":" + first.path("version").asInt() + ",\"reason\":\"Correct recipient\"}").statusCode()).isEqualTo(200);
    assertThat(JSON.readTree(call("GET", delivery + "/proof", courier, null).body()).path("reviewStatus").asText()).isEqualTo("REJECTED");
    UUID correctedKey = UUID.randomUUID();
    photoStorage.loseNextUploadResponse();
    assertThat(upload(delivery, courier, correctedKey, "Corrected").statusCode()).isEqualTo(502);
    assertThat(upload(delivery, courier, correctedKey, "Corrected").statusCode()).isEqualTo(201);

    var revised = pendingReview(parcel);
    assertThat(revised.path("recipientName").asText()).isEqualTo("Corrected");
    assertThat(revised.path("id").asText()).isNotEqualTo(first.path("id").asText());
    String revisedPath = REVIEWS + "/" + revised.path("id").asText();
    assertThat(ledger(courier)).isEmpty();
    assertThat(call("POST", revisedPath + "/approve", dispatcherToken,
        "{\"version\":" + revised.path("version").asInt() + "}").statusCode()).isEqualTo(200);
    assertThat(call("POST", revisedPath + "/complete", dispatcherToken, null).statusCode()).isEqualTo(200);
    try (var db = java.sql.DriverManager.getConnection(jdbcUrl("parcel_pricing_db"), "parcel_pricing_user", "parcel-pricing-only");
         var query = db.prepareStatement("SELECT status FROM parcel.parcel WHERE id=?")) {
      query.setObject(1, UUID.fromString(parcel));
      try (var rows = query.executeQuery()) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getString(1)).isEqualTo("DELIVERED");
      }
    }
    var earning = ledger(courier);
    assertThat(earning).hasSize(1);
    assertThat(earning.get(0).path("amountLkr").isNull()).isTrue();
    assertThat(call("POST", "/api/v1/dispatch/earnings/rate", courier, "{\"amountLkr\":125.50}").statusCode()).isEqualTo(403);
    assertThat(call("POST", "/api/v1/dispatch/earnings/rate", dispatcherToken, "{\"amountLkr\":125.50}").statusCode()).isEqualTo(200);
    assertThat(call("POST", "/api/v1/dispatch/earnings/rate", dispatcherToken, "{\"amountLkr\":150}").statusCode()).isEqualTo(200);
    assertThat(ledger(courier).getFirst().path("amountLkr").decimalValue()).isEqualByComparingTo("125.50");

    var payment = JSON.createObjectNode();
    payment.put("courierProfileId", profile);
    payment.putArray("parcelIds").add(parcel);
    payment.put("paymentReference", "synthetic-payment");
    payment.put("confirmed", true);
    payment.put("paidOn", java.time.LocalDate.now(java.time.ZoneId.of("Asia/Colombo")).toString());
    String payout = "/api/v1/dispatch/earnings/payouts";
    assertThat(call("POST", payout, dispatcherToken, payment.toString()).statusCode()).isEqualTo(200);
    assertThat(call("POST", payout, dispatcherToken, payment.toString()).statusCode()).isEqualTo(409);
    assertThat(ledger(courier).getFirst().path("paymentReference").asText()).isEqualTo("synthetic-payment");
    var payouts = call("GET", "/api/v1/courier/earnings/payouts", courier, null);
    assertThat(payouts.statusCode()).isEqualTo(200);
    var recorded = JSON.readTree(payouts.body()).get(0);
    assertThat(recorded.path("paymentReference").asText()).isEqualTo("synthetic-payment");
    assertThat(recorded.path("amountLkr").decimalValue()).isEqualByComparingTo("125.50");
    assertThat(recorded.path("deliveryCount").asInt()).isEqualTo(1);
    verifyDeliveredWebhook(receiver, merchant, parcel, signingSecret);

    Awaitility.await().atMost(Duration.ofSeconds(90)).pollInterval(Duration.ofSeconds(1)).untilAsserted(() -> {
      try (var db = DriverManager.getConnection(jdbcUrl("tracking_reporting_db"), "tracking_user", "tracking-only");
           var query = db.prepareStatement(
               "SELECT count(*) FROM tracking.tracking_event WHERE parcel_id=? AND status='DELIVERED'")) {
        query.setObject(1, UUID.fromString(parcel));
        try (var rows = query.executeQuery()) {
          assertThat(rows.next()).isTrue();
          assertThat(rows.getInt(1)).isEqualTo(1);
        }
      }
      var inbox = call("GET", "/api/v1/notifications?portal=COURIER", courier, null);
      assertThat(inbox.statusCode()).isEqualTo(200);
      var types = new java.util.HashSet<String>();
      JSON.readTree(inbox.body()).path("items").forEach(item -> types.add(item.path("type").asText()));
      assertThat(types).contains("EARNING_RECORDED", "PAYOUT_RECORDED");
    });
  }

  private void verifyDeliveredWebhook(MockWebServer receiver, String merchant, String parcel, String secret) throws Exception {
    RecordedRequest delivery;
    String body;
    do {
      delivery = receiver.takeRequest(45, TimeUnit.SECONDS);
      assertThat(delivery).as("isolated merchant webhook").isNotNull();
      body = delivery.getBody().readUtf8();
    } while (!JSON.readTree(body).path("payload").path("status").asText().equals("DELIVERED"));
    String event = delivery.getHeader("X-SwiftDrop-Event-Id");
    assertThat(event).isNotBlank();
    assertThat(hmac(secret, delivery.getHeader("X-SwiftDrop-Timestamp"), body)
        .equals(delivery.getHeader("X-SwiftDrop-Signature"))).isTrue();
    Awaitility.await().atMost(Duration.ofSeconds(20)).untilAsserted(() -> {
      var response = call("GET", "/api/v1/merchant/webhooks/deliveries?status=SUCCEEDED", merchant, null);
      assertThat(response.statusCode()).isEqualTo(200);
      assertThat(JSON.readTree(response.body()).path("items")).anySatisfy(row -> {
        assertThat(row.path("eventId").asText()).isEqualTo(event);
        assertThat(row.path("parcelId").asText()).isEqualTo(parcel);
        assertThat(row.path("attempts").asInt()).isEqualTo(1);
      });
      var dispatcher = call("GET", "/api/v1/admin/webhook-deliveries", dispatcherToken, null);
      assertThat(dispatcher.statusCode()).isEqualTo(200);
      assertThat(JSON.readTree(dispatcher.body()).path("webhooks")).anySatisfy(row -> {
        assertThat(row.path("eventId").asText()).isEqualTo(event);
        assertThat(row.path("parcelId").asText()).isEqualTo(parcel);
        assertThat(row.path("responseStatus").asInt()).isEqualTo(200);
      });
    });
  }

  private java.util.List<com.fasterxml.jackson.databind.JsonNode> ledger(String courier) throws Exception {
    var response = call("GET", "/api/v1/courier/earnings", courier, null);
    assertThat(response.statusCode()).isEqualTo(200);
    var rows = new java.util.ArrayList<com.fasterxml.jackson.databind.JsonNode>();
    JSON.readTree(response.body()).forEach(rows::add);
    return rows;
  }


  private com.fasterxml.jackson.databind.JsonNode pendingReview(String parcel) throws Exception {
    var results = call("GET", REVIEWS, dispatcherToken, null);
    assertThat(results.statusCode()).isEqualTo(200);
    for (var row : JSON.readTree(results.body())) if (row.path("parcelId").asText().equals(parcel)) return row;
    throw new AssertionError("Pending photo review was not returned");
  }

  private HttpResponse<String> upload(String delivery, String bearer, UUID key, String recipient) throws Exception {
    String boundary = "proof-" + UUID.randomUUID();
    var bytes = new java.io.ByteArrayOutputStream();
    for (var field : java.util.Map.of("recipientName",recipient,"proofReference","synthetic-proof").entrySet()) {
      bytes.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"" + field.getKey() + "\"\r\n\r\n"
          + field.getValue() + "\r\n").getBytes(StandardCharsets.UTF_8));
    }
    bytes.write(("--" + boundary + "\r\nContent-Disposition: form-data; name=\"photo\"; filename=\"proof.png\"\r\n"
        + "Content-Type: image/png\r\n\r\n").getBytes(StandardCharsets.UTF_8));
    bytes.write(PNG);
    bytes.write(("\r\n--" + boundary + "--\r\n").getBytes(StandardCharsets.UTF_8));
    return HTTP.send(HttpRequest.newBuilder(URI.create(fixtureUrl(18080) + delivery + "/proof-photo"))
        .timeout(Duration.ofSeconds(30)).header("Authorization","Bearer " + bearer)
        .header("Idempotency-Key",key.toString()).header("Content-Type","multipart/form-data; boundary=" + boundary)
        .POST(HttpRequest.BodyPublishers.ofByteArray(bytes.toByteArray())).build(), HttpResponse.BodyHandlers.ofString());
  }
}
