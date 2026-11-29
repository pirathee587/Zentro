package com.zentro.gateway.security;

import java.time.Instant;
import java.util.Map;
import java.time.Duration;
import org.springframework.http.MediaType;
import org.springframework.stereotype.Component;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.web.client.RestClient;

/** Retrieves and caches the Gateway's short-lived Keycloak SERVICE token for S1 gRPC calls. */
@Component
public class GatewayServiceTokenProvider {
  private final RestClient client = createClient();
  private final String tokenUri;
  private final String clientId;
  private final String clientSecret;
  private String cachedToken;
  private Instant validUntil = Instant.EPOCH;

  private static RestClient createClient() {
    var httpClient = java.net.http.HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(3)).build();
    var factory = new org.springframework.http.client.JdkClientHttpRequestFactory(httpClient);
    factory.setReadTimeout(Duration.ofSeconds(5));
    return RestClient.builder().requestFactory(factory).build();
  }

  public GatewayServiceTokenProvider(
      @org.springframework.beans.factory.annotation.Value("${zentro.service.token-uri:}") String tokenUri,
      @org.springframework.beans.factory.annotation.Value("${zentro.service.client-id:zentro-gateway-service}") String clientId,
      @org.springframework.beans.factory.annotation.Value("${zentro.service.client-secret:}") String clientSecret) {
    this.tokenUri = tokenUri == null ? "" : tokenUri;
    this.clientId = clientId == null ? "" : clientId;
    this.clientSecret = clientSecret == null ? "" : clientSecret;
  }

  public synchronized String token() {
    if (cachedToken != null && Instant.now().isBefore(validUntil)) return cachedToken;
    if (tokenUri.isBlank() || clientId.isBlank() || clientSecret.isBlank()) {
      throw new IllegalStateException("Gateway SERVICE credentials are not configured.");
    }
    var form = new LinkedMultiValueMap<String, String>() {
      @Override public String toString() { return "[client credentials redacted]"; }
    };
    form.add("grant_type", "client_credentials");
    form.add("client_id", clientId);
    form.add("client_secret", clientSecret);
    Map<?, ?> body = client.post().uri(tokenUri)
        .contentType(MediaType.APPLICATION_FORM_URLENCODED)
        .body(form)
        .retrieve()
        .body(Map.class);
    if (body == null || !(body.get("access_token") instanceof String value) || value.isBlank()
        || !(body.get("expires_in") instanceof Number expires) || expires.longValue() <= 0) {
      throw new IllegalStateException("Invalid OAuth2 token response from identity provider.");
    }
    cachedToken = value;
    validUntil = Instant.now().plusSeconds(Math.max(0, Math.min(expires.longValue(), 3600) - 30));
    return cachedToken;
  }

  public synchronized void invalidate() {
    cachedToken = null;
    validUntil = Instant.EPOCH;
  }
}
