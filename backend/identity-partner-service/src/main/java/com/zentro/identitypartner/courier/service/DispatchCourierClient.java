package com.zentro.identitypartner.courier.service;

import java.time.Duration;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.client.RestClientResponseException;
import org.springframework.web.server.ResponseStatusException;

/**
 * Checks S3 dispatch-courier-service for ongoing deliveries before archiving a courier profile.
 */
@Component
public class DispatchCourierClient {
  public record ActiveDeliveriesResponse(UUID courierId, long activeDeliveries, boolean hasOngoingDeliveries) {}

  private final RestClient http;

  public DispatchCourierClient(
      RestClient.Builder builder,
      @Value("${zentro.dispatch.base-url:http://localhost:8083}") String baseUrl) {
    var transport = java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    var factory = new JdkClientHttpRequestFactory(transport);
    factory.setReadTimeout(Duration.ofSeconds(5));
    this.http = builder.baseUrl(baseUrl).requestFactory(factory).build();
  }

  public long countOngoingDeliveries(UUID courierId, String bearerToken) {
    if (bearerToken == null || bearerToken.isBlank()) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Dispatcher authentication token is required.");
    }
    try {
      ActiveDeliveriesResponse response = http.get()
          .uri("/api/v1/dispatch/couriers/{courierId}/active-deliveries", courierId)
          .headers(h -> h.setBearerAuth(bearerToken))
          .retrieve()
          .body(ActiveDeliveriesResponse.class);
      if (response == null) {
        throw unavailable();
      }
      return Math.max(0L, response.activeDeliveries());
    } catch (RestClientResponseException ex) {
      int status = ex.getStatusCode().value();
      if (status == 401 || status == 403) {
        throw new ResponseStatusException(HttpStatus.valueOf(status),
            "Not authorized to verify courier delivery assignments.");
      }
      throw unavailable();
    } catch (RestClientException ex) {
      throw unavailable();
    }
  }

  private static ResponseStatusException unavailable() {
    return new ResponseStatusException(
        HttpStatus.SERVICE_UNAVAILABLE,
        "Unable to verify courier active deliveries. Please try again later.");
  }
}
