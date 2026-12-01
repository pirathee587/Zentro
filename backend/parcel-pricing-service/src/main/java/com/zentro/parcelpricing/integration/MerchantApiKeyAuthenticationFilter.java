package com.zentro.parcelpricing.integration;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyResponse;
import com.zentro.parcelpricing.integration.IdentityMerchantClient.MerchantApiKeyPrincipal;
import com.zentro.security.error.ProblemDetailsSecurityHandlers;
import io.grpc.StatusRuntimeException;
import jakarta.servlet.FilterChain;
import jakarta.servlet.ServletException;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.util.List;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ProblemDetail;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.security.authentication.BadCredentialsException;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.web.AuthenticationEntryPoint;
import org.springframework.security.web.access.AccessDeniedHandler;
import org.springframework.web.filter.OncePerRequestFilter;

/** Authenticates X-API-Key only for GET/POST on the merchant order collection and GET on one order by UUID. */
public class MerchantApiKeyAuthenticationFilter extends OncePerRequestFilter {
  public static final String API_KEY_HEADER = "X-API-Key";
  private static final String ORDER_PATH = "/api/v1/merchant/orders";
  private static final java.util.regex.Pattern ORDER_DETAIL_PATH = java.util.regex.Pattern.compile(
      "^/api/v1/merchant/orders/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$");

  private final IdentityPartnerGrpcClient identity;
  private final ObjectMapper mapper;
  private final AuthenticationEntryPoint authenticationEntryPoint;
  private final AccessDeniedHandler accessDeniedHandler;

  public MerchantApiKeyAuthenticationFilter(IdentityPartnerGrpcClient identity, ObjectMapper mapper) {
    this.identity = identity;
    this.mapper = mapper;
    this.authenticationEntryPoint = ProblemDetailsSecurityHandlers.authenticationEntryPoint(mapper);
    this.accessDeniedHandler = ProblemDetailsSecurityHandlers.accessDeniedHandler(mapper);
  }

  @Override
  protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
      throws ServletException, IOException {
    if (!isIntegrationRoute(request) || request.getHeader(API_KEY_HEADER) == null) {
      chain.doFilter(request, response);
      return;
    }

    var values = request.getHeaders(API_KEY_HEADER);
    if (values == null || !values.hasMoreElements()) {
      reject(request, response);
      return;
    }
    String key = values.nextElement();
    if (values.hasMoreElements() || key == null || key.isBlank()
        || request.getHeader("Authorization") != null) {
      reject(request, response);
      return;
    }

    ValidateMerchantApiKeyResponse validation;
    try {
      validation = identity.validateMerchantApiKey(key);
    } catch (org.springframework.web.server.ResponseStatusException error) {
      if (error.getStatusCode().value() == HttpStatus.UNAUTHORIZED.value()) reject(request, response);
      else if (error.getStatusCode().value() == HttpStatus.FORBIDDEN.value()) deny(request, response);
      else unavailable(request, response);
      return;
    } catch (StatusRuntimeException error) {
      unavailable(request, response);
      return;
    } catch (RuntimeException error) {
      unavailable(request, response);
      return;
    }

    if (validation.getRevoked()) {
      reject(request, response);
      return;
    }
    if (!validation.getMerchantEligible()) {
      deny(request, response);
      return;
    }
    if (!validation.getActive() || validation.getKeycloakSubject().isBlank()) {
      reject(request, response);
      return;
    }

    var principal = new MerchantApiKeyPrincipal(validation.getKeycloakSubject());
    var authentication = UsernamePasswordAuthenticationToken.authenticated(
        principal, null, List.of(new SimpleGrantedAuthority("ROLE_MERCHANT")));
    var context = SecurityContextHolder.createEmptyContext();
    context.setAuthentication(authentication);
    SecurityContextHolder.setContext(context);
    try {
      chain.doFilter(request, response);
    } finally {
      SecurityContextHolder.clearContext();
    }
  }

  private static boolean isIntegrationRoute(HttpServletRequest request) {
    String path = request.getRequestURI();
    String method = request.getMethod();
    return (ORDER_PATH.equals(path) && ("GET".equals(method) || "POST".equals(method)))
        || ("GET".equals(method) && ORDER_DETAIL_PATH.matcher(path).matches());
  }

  private void reject(HttpServletRequest request, HttpServletResponse response) throws IOException, ServletException {
    authenticationEntryPoint.commence(request, response, new BadCredentialsException("Merchant API key rejected."));
  }

  private void deny(HttpServletRequest request, HttpServletResponse response) throws IOException, ServletException {
    accessDeniedHandler.handle(request, response, new AccessDeniedException("Merchant account is not eligible."));
  }

  private void unavailable(HttpServletRequest request, HttpServletResponse response) throws IOException {
    ProblemDetail problem = ProblemDetail.forStatusAndDetail(
        HttpStatus.SERVICE_UNAVAILABLE, "Merchant authentication is temporarily unavailable.");
    problem.setTitle(HttpStatus.SERVICE_UNAVAILABLE.getReasonPhrase());
    problem.setInstance(java.net.URI.create(request.getRequestURI()));
    response.setStatus(HttpStatus.SERVICE_UNAVAILABLE.value());
    response.setContentType(MediaType.APPLICATION_PROBLEM_JSON_VALUE);
    mapper.writeValue(response.getOutputStream(), problem);
  }
}
