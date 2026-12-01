package com.zentro.gateway.security;

import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyResponse;
import com.zentro.gateway.exception.ProblemWriter;
import io.grpc.Status;
import io.grpc.StatusRuntimeException;
import java.util.List;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.ReactiveSecurityContextHolder;
import org.springframework.security.config.web.server.SecurityWebFiltersOrder;
import org.springframework.web.server.ServerWebExchange;
import org.springframework.web.server.WebFilter;
import org.springframework.web.server.WebFilterChain;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

/**
 * Accepts API keys only on merchant order list/create ({@code GET|POST /api/v1/merchant/orders}) and order detail
 * ({@code GET /api/v1/merchant/orders/{uuid}}); all other auth remains JWT-based.
 */
public class MerchantApiKeyAuthenticationWebFilter implements WebFilter {
  public static final String HEADER = "X-API-Key";
  private static final String ORDER_PATH = "/api/v1/merchant/orders";
  private static final java.util.regex.Pattern ORDER_DETAIL_PATH = java.util.regex.Pattern.compile(
      "^/api/v1/merchant/orders/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");
  private final GatewayIdentityGrpcClient identity;

  public MerchantApiKeyAuthenticationWebFilter(GatewayIdentityGrpcClient identity) {
    this.identity = identity;
  }

  @Override
  public Mono<Void> filter(ServerWebExchange exchange, WebFilterChain chain) {
    if (!isIntegrationRoute(exchange) || exchange.getRequest().getHeaders().get(HEADER) == null) {
      return chain.filter(exchange);
    }
    List<String> keys = exchange.getRequest().getHeaders().get(HEADER);
    if (keys == null || keys.size() != 1 || keys.getFirst() == null || keys.getFirst().isBlank()
        || exchange.getRequest().getHeaders().get(HttpHeaders.AUTHORIZATION) != null) {
      return unauthorized(exchange);
    }

    Mono<ValidateMerchantApiKeyResponse> validation = Mono
        .fromCallable(() -> identity.validateMerchantApiKey(keys.getFirst()))
        .subscribeOn(Schedulers.boundedElastic())
        .onErrorMap(error -> new IdentityValidationException(error));
    return validation
        .flatMap(result -> authenticate(exchange, chain, result))
        .onErrorResume(IdentityValidationException.class, error -> mapIdentityFailure(exchange, error.getCause()));
  }

  private Mono<Void> authenticate(
      ServerWebExchange exchange, WebFilterChain chain, ValidateMerchantApiKeyResponse result) {
    if (result.getRevoked()) return unauthorized(exchange);
    if (!result.getMerchantEligible()) {
      return ProblemWriter.write(exchange.getResponse(), HttpStatus.FORBIDDEN,
          "Forbidden", "An active, approved merchant account is required.", ORDER_PATH);
    }
    if (!result.getActive() || result.getKeycloakSubject().isBlank()) return unauthorized(exchange);

    var principal = new MerchantApiKeyPrincipal(result.getKeycloakSubject());
    var authentication = UsernamePasswordAuthenticationToken.authenticated(
        principal, null, List.of(new SimpleGrantedAuthority("ROLE_MERCHANT")));
    return chain.filter(exchange)
        .contextWrite(ReactiveSecurityContextHolder.withAuthentication(authentication));
  }

  private Mono<Void> mapIdentityFailure(ServerWebExchange exchange, Throwable cause) {
    if (cause instanceof StatusRuntimeException error) {
      Status.Code code = error.getStatus().getCode();
      if (code == Status.Code.NOT_FOUND || code == Status.Code.INVALID_ARGUMENT) return unauthorized(exchange);
    }
    return ProblemWriter.write(exchange.getResponse(), HttpStatus.SERVICE_UNAVAILABLE,
        "Service Unavailable", "Merchant authentication is temporarily unavailable.", ORDER_PATH);
  }

  private static final class IdentityValidationException extends RuntimeException {
    private IdentityValidationException(Throwable cause) { super(cause); }
  }

  private static boolean isIntegrationRoute(ServerWebExchange exchange) {
    String path = exchange.getRequest().getPath().value();
    HttpMethod method = exchange.getRequest().getMethod();
    return (ORDER_PATH.equals(path) && (HttpMethod.GET.equals(method) || HttpMethod.POST.equals(method)))
        || (HttpMethod.GET.equals(method) && ORDER_DETAIL_PATH.matcher(path).matches());
  }

  private static Mono<Void> unauthorized(ServerWebExchange exchange) {
    return ProblemWriter.write(exchange.getResponse(), HttpStatus.UNAUTHORIZED,
        "Unauthorized", "Merchant API key is invalid or missing.", ORDER_PATH);
  }

  public record MerchantApiKeyPrincipal(String keycloakSubject) {}
}
