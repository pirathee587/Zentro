package com.zentro.gateway.filters;

import static org.assertj.core.api.Assertions.assertThat;

import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.springframework.cloud.gateway.filter.GatewayFilterChain;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.http.HttpStatus;
import org.springframework.mock.http.server.reactive.MockServerHttpRequest;
import org.springframework.mock.web.server.MockServerWebExchange;
import reactor.core.publisher.Mono;

class UpstreamResponseSanitizingFilterTest {
  private final UpstreamResponseSanitizingFilter filter = new UpstreamResponseSanitizingFilter();

  @Test
  void replacesUpstream5xxResponseWithSafe502ProblemJson() {
    MockServerWebExchange exchange = MockServerWebExchange.from(
        MockServerHttpRequest.get("/api/v1/zones").build());
    GatewayFilterChain chain = mutated -> {
      mutated.getResponse().setStatusCode(HttpStatus.INTERNAL_SERVER_ERROR);
      DataBuffer raw = mutated.getResponse().bufferFactory()
          .wrap("internal stack trace on host-db-01".getBytes(StandardCharsets.UTF_8));
      return mutated.getResponse().writeWith(Mono.just(raw));
    };

    filter.filter(exchange, chain).block();

    assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.BAD_GATEWAY);
    String body = exchange.getResponse().getBodyAsString().block();
    assertThat(body).contains("\"status\":502", "\"title\":\"Bad Gateway\"", "\"instance\":\"/api/v1/zones\"");
    assertThat(body).doesNotContain("host-db-01", "stack trace");
  }

  @Test
  void passesThroughNon5xxUpstreamResponsesUnchanged() {
    MockServerWebExchange exchange = MockServerWebExchange.from(
        MockServerHttpRequest.get("/api/v1/zones").build());
    GatewayFilterChain chain = mutated -> {
      mutated.getResponse().setStatusCode(HttpStatus.OK);
      DataBuffer raw = mutated.getResponse().bufferFactory()
          .wrap("{\"ok\":true}".getBytes(StandardCharsets.UTF_8));
      return mutated.getResponse().writeWith(Mono.just(raw));
    };

    filter.filter(exchange, chain).block();

    assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.OK);
    assertThat(exchange.getResponse().getBodyAsString().block()).isEqualTo("{\"ok\":true}");
  }

  @Test
  void keepsUpstream503AsSafe503ProblemJson() {
    MockServerWebExchange exchange = MockServerWebExchange.from(
        MockServerHttpRequest.post("/api/v1/merchant/webhooks").build());
    GatewayFilterChain chain = mutated -> {
      mutated.getResponse().setStatusCode(HttpStatus.SERVICE_UNAVAILABLE);
      mutated.getResponse().getHeaders().set("Retry-After", "30");
      DataBuffer raw = mutated.getResponse().bufferFactory()
          .wrap("{\"detail\":\"cipher key missing on notification-host-7\"}".getBytes(StandardCharsets.UTF_8));
      return mutated.getResponse().writeWith(Mono.just(raw));
    };

    filter.filter(exchange, chain).block();

    assertThat(exchange.getResponse().getStatusCode()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
    assertThat(exchange.getResponse().getHeaders().getFirst("Retry-After")).isEqualTo("30");
    String body = exchange.getResponse().getBodyAsString().block();
    assertThat(body).contains("\"status\":503", "\"title\":\"Service Unavailable\"");
    assertThat(body).doesNotContain("notification-host-7", "cipher");
  }
}
