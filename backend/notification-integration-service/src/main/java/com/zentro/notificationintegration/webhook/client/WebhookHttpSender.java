package com.zentro.notificationintegration.webhook.client;

import com.zentro.notificationintegration.webhook.config.WebhookProperties;
import com.zentro.notificationintegration.webhook.validation.WebhookUrlValidator;
import com.zentro.notificationintegration.webhook.exception.InvalidWebhookUrlException;
import jakarta.annotation.PreDestroy;
import javax.net.ssl.SSLContext;
import org.apache.hc.client5.http.ssl.ClientTlsStrategyBuilder;
import java.io.IOException;
import java.net.InetAddress;
import java.net.UnknownHostException;
import org.apache.hc.client5.http.DnsResolver;
import org.apache.hc.client5.http.config.ConnectionConfig;
import org.apache.hc.client5.http.config.RequestConfig;
import org.apache.hc.client5.http.classic.methods.HttpPost;
import org.apache.hc.client5.http.impl.classic.CloseableHttpClient;
import org.apache.hc.client5.http.impl.classic.HttpClients;
import org.apache.hc.client5.http.impl.io.PoolingHttpClientConnectionManagerBuilder;
import org.apache.hc.core5.http.ContentType;
import org.apache.hc.core5.http.io.entity.StringEntity;
import org.apache.hc.core5.util.Timeout;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.net.http.HttpTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Component;

/**
 * Outbound adapter for merchant endpoints. One POST per attempt with the agreed headers; connect
 * timeout 2 s and response timeout 5 s by default; redirects are never followed; the response body is discarded,
 * only the status code is returned. Never throws for network problems: they become a {@link WebhookSendResult}.
 */
@Component
public class WebhookHttpSender {
  public static final String EVENT_ID_HEADER = "X-SwiftDrop-Event-Id";
  public static final String EVENT_TYPE_HEADER = "X-SwiftDrop-Event-Type";
  public static final String TIMESTAMP_HEADER = "X-SwiftDrop-Timestamp";
  public static final String SIGNATURE_HEADER = "X-SwiftDrop-Signature";
  static final String USER_AGENT = "SwiftDrop-Webhooks/1.0";

  /** One signed request to send. {@code body} is sent byte for byte as signed. */
  public record SignedRequest(URI url, String eventId, String eventType, long timestamp, String signature,
      String body) {
    @Override
    public String toString() {
      return "SignedRequest[eventId=" + eventId + ", eventType=" + eventType + "]";
    }
  }

  private final HttpClient client;
  private final Duration readTimeout;
  private final CloseableHttpClient pinnedClient;

  @Autowired
  public WebhookHttpSender(WebhookProperties properties, WebhookUrlValidator validator) {
    this(properties,validator,null);
  }

  WebhookHttpSender(WebhookProperties properties, WebhookUrlValidator validator, SSLContext trust) {
    this.client = null;
    this.readTimeout = Duration.ofMillis(properties.http().readTimeoutMs());
    var manager = PoolingHttpClientConnectionManagerBuilder.create()
        .setDefaultConnectionConfig(ConnectionConfig.custom()
            .setConnectTimeout(Timeout.ofMilliseconds(properties.http().connectTimeoutMs()))
            .setSocketTimeout(Timeout.ofMilliseconds(readTimeout.toMillis())).build())
        .setDnsResolver(new DnsResolver() {
          @Override public InetAddress[] resolve(String host) throws UnknownHostException {
            try {
              return validator.resolveAllowed(host);
            } catch (InvalidWebhookUrlException denied) {
              throw new UnknownHostException("Webhook destination rejected");
            }
          }
          @Override public String resolveCanonicalHostname(String host) { return host; }
        });
    if (trust != null)
      manager.setTlsSocketStrategy(ClientTlsStrategyBuilder.create().setSslContext(trust).buildClassic());
    this.pinnedClient = HttpClients.custom().setConnectionManager(manager.build())
        .disableRedirectHandling().disableAutomaticRetries()
        .setDefaultRequestConfig(RequestConfig.custom()
            .setConnectionRequestTimeout(Timeout.ofMilliseconds(readTimeout.toMillis()))
            .setResponseTimeout(Timeout.ofMilliseconds(readTimeout.toMillis())).build())
        .build();
  }

  @PreDestroy
  void close() throws IOException {
    if (pinnedClient != null) pinnedClient.close();
  }

  WebhookHttpSender(HttpClient client, Duration readTimeout) {
    this.client = client;
    this.pinnedClient = null;
    this.readTimeout = readTimeout;
  }

  public WebhookSendResult send(SignedRequest request) {
    if (pinnedClient != null) return sendPinned(request);
    HttpRequest http = HttpRequest.newBuilder(request.url())
        .timeout(readTimeout)
        .header("Content-Type", "application/json")
        .header("User-Agent", USER_AGENT)
        .header(EVENT_ID_HEADER, request.eventId())
        .header(EVENT_TYPE_HEADER, request.eventType())
        .header(TIMESTAMP_HEADER, Long.toString(request.timestamp()))
        .header(SIGNATURE_HEADER, request.signature())
        .POST(HttpRequest.BodyPublishers.ofString(request.body(), StandardCharsets.UTF_8))
        .build();
    try {
      HttpResponse<Void> response = client.send(http, HttpResponse.BodyHandlers.discarding());
      return WebhookSendResult.response(response.statusCode());
    } catch (HttpTimeoutException ex) {
      return WebhookSendResult.timeout();
    } catch (IOException ex) {
      return WebhookSendResult.networkError("network error: " + ex.getClass().getSimpleName());
    } catch (InterruptedException ex) {
      Thread.currentThread().interrupt();
      return WebhookSendResult.networkError("interrupted");
    } catch (IllegalArgumentException ex) {
      return WebhookSendResult.networkError("invalid request");
    }
  }
  private WebhookSendResult sendPinned(SignedRequest request) {
    HttpPost http = new HttpPost(request.url());
    http.setHeader("Content-Type", "application/json");
    http.setHeader("User-Agent", USER_AGENT);
    http.setHeader(EVENT_ID_HEADER, request.eventId());
    http.setHeader(EVENT_TYPE_HEADER, request.eventType());
    http.setHeader(TIMESTAMP_HEADER, Long.toString(request.timestamp()));
    http.setHeader(SIGNATURE_HEADER, request.signature());
    http.setEntity(new StringEntity(request.body(), ContentType.APPLICATION_JSON));
    try (var response = pinnedClient.executeOpen(null, http, null)) {
      return WebhookSendResult.response(response.getCode());
    } catch (java.net.SocketTimeoutException ex) {
      return WebhookSendResult.timeout();
    } catch (IOException | IllegalArgumentException ex) {
      return WebhookSendResult.networkError("network error: " + ex.getClass().getSimpleName());
    }
  }

}
