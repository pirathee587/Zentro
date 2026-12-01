package com.zentro.parcelpricing.integration;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyResponse;
import jakarta.servlet.FilterChain;
import java.util.List;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.http.HttpStatus;

class MerchantApiKeyAuthenticationFilterTest {
  private static final String KEY = "synthetic-test-key-do-not-use";
  private final IdentityPartnerGrpcClient identity = mock(IdentityPartnerGrpcClient.class);
  private final MerchantApiKeyAuthenticationFilter filter = new MerchantApiKeyAuthenticationFilter(identity, new ObjectMapper());

  @AfterEach
  void clearSecurityContext() {
    SecurityContextHolder.clearContext();
  }

  @Test
  void validKeyEstablishesOnlyTheIdentityReturnedByIdentityService() throws Exception {
    when(identity.validateMerchantApiKey(KEY)).thenReturn(ValidateMerchantApiKeyResponse.newBuilder()
        .setKeycloakSubject("merchant-a-subject").setActive(true).setMerchantEligible(true).build());
    MockHttpServletRequest request = request("GET", "/api/v1/merchant/orders");
    request.addHeader("X-API-Key", KEY);
    MockHttpServletResponse response = new MockHttpServletResponse();
    var observed = new java.util.concurrent.atomic.AtomicReference<org.springframework.security.core.Authentication>();

    filter.doFilter(request, response, (req, res) -> observed.set(SecurityContextHolder.getContext().getAuthentication()));

    assertThat(response.getStatus()).isEqualTo(200);
    assertThat(observed.get().getAuthorities()).extracting("authority").containsExactly("ROLE_MERCHANT");
    assertThat(((IdentityMerchantClient.MerchantApiKeyPrincipal) observed.get().getPrincipal()).keycloakSubject())
        .isEqualTo("merchant-a-subject");
    assertThat(observed.get().getCredentials()).isNull();
    verify(identity).validateMerchantApiKey(KEY);
  }

  @Test
  void invalidOrRevokedKeyGets401AndInactiveMerchantGets403() throws Exception {
    when(identity.validateMerchantApiKey("invalid"))
        .thenThrow(new ResponseStatusException(HttpStatus.UNAUTHORIZED));
    when(identity.validateMerchantApiKey("revoked"))
        .thenReturn(ValidateMerchantApiKeyResponse.newBuilder().setRevoked(true).build());
    when(identity.validateMerchantApiKey("inactive-merchant"))
        .thenReturn(ValidateMerchantApiKeyResponse.newBuilder().setMerchantEligible(false).build());

    assertRejected("invalid", 401);
    assertRejected("revoked", 401);
    assertRejected("inactive-merchant", 403);
  }

  @Test
  void validKeyAuthenticatesOrderDetailByUuid() throws Exception {
    when(identity.validateMerchantApiKey(KEY)).thenReturn(ValidateMerchantApiKeyResponse.newBuilder()
        .setKeycloakSubject("merchant-a-subject").setActive(true).setMerchantEligible(true).build());
    MockHttpServletRequest request = request("GET", "/api/v1/merchant/orders/11111111-1111-1111-1111-111111111111");
    request.addHeader("X-API-Key", KEY);
    var observed = new java.util.concurrent.atomic.AtomicReference<org.springframework.security.core.Authentication>();

    filter.doFilter(request, new MockHttpServletResponse(),
        (req, res) -> observed.set(SecurityContextHolder.getContext().getAuthentication()));

    assertThat(((IdentityMerchantClient.MerchantApiKeyPrincipal) observed.get().getPrincipal()).keycloakSubject())
        .isEqualTo("merchant-a-subject");
  }

  @Test
  void apiKeyIsNotAnAuthenticationMechanismForOtherMethodsOrPaths() throws Exception {
    for (String[] route : List.of(
        new String[] {"GET", "/api/v1/merchant/orders/summary"},
        new String[] {"GET", "/api/v1/merchant/orders/billing"},
        new String[] {"DELETE", "/api/v1/merchant/orders/11111111-1111-1111-1111-111111111111"},
        new String[] {"POST", "/api/v1/merchant/orders/11111111-1111-1111-1111-111111111111"})) {
      MockHttpServletRequest other = request(route[0], route[1]);
      other.addHeader("X-API-Key", KEY);
      MockHttpServletResponse response = new MockHttpServletResponse();
      var called = new java.util.concurrent.atomic.AtomicBoolean();

      filter.doFilter(other, response, (req, res) -> called.set(true));

      assertThat(called.get()).isTrue();
      assertThat(response.getStatus()).isEqualTo(200);
    }
    verifyNoInteractions(identity);
  }

  @Test
  void ambiguousJwtAndApiKeyRequestIsRejectedWithoutValidation() throws Exception {
    MockHttpServletRequest request = request("GET", "/api/v1/merchant/orders");
    request.addHeader("X-API-Key", KEY);
    request.addHeader("Authorization", "Bearer synthetic-jwt");
    MockHttpServletResponse response = new MockHttpServletResponse();

    filter.doFilter(request, response, mock(FilterChain.class));

    assertThat(response.getStatus()).isEqualTo(401);
    verifyNoInteractions(identity);
  }

  private void assertRejected(String key, int status) throws Exception {
    MockHttpServletRequest request = request("POST", "/api/v1/merchant/orders");
    request.addHeader("X-API-Key", key);
    MockHttpServletResponse response = new MockHttpServletResponse();
    FilterChain chain = mock(FilterChain.class);
    filter.doFilter(request, response, chain);
    assertThat(response.getStatus()).isEqualTo(status);
    verifyNoInteractions(chain);
  }

  private static MockHttpServletRequest request(String method, String path) {
    MockHttpServletRequest request = new MockHttpServletRequest();
    request.setMethod(method);
    request.setRequestURI(path);
    request.setServletPath(path);
    return request;
  }
}
