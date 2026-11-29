package com.zentro.identitypartner.grpc;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.*;

import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyRequest;
import com.zentro.contracts.identity.v1.ValidateMerchantApiKeyResponse;
import com.zentro.identitypartner.courier.service.CourierProfileService;
import com.zentro.identitypartner.grpc.service.IdentityPartnerGrpcService;
import com.zentro.identitypartner.merchant.dto.ValidatedMerchantApiKey;
import com.zentro.identitypartner.merchant.service.MerchantApiKeyService;
import io.grpc.Status;
import io.grpc.stub.StreamObserver;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;

class IdentityPartnerApiKeyValidationTest {
  private final MerchantApiKeyService apiKeys = mock(MerchantApiKeyService.class);
  private final IdentityPartnerGrpcService service = service();

  @Test
  void validatesSecretAndReturnsOnlyActiveMerchantIdentity() {
    String syntheticSecret = "synthetic-test-secret";
    when(apiKeys.validateKey(syntheticSecret)).thenReturn(Optional.of(new ValidatedMerchantApiKey(
        UUID.randomUUID(), UUID.randomUUID(), "merchant-subject", "zn_live_fakeprefix", true, false, true)));
    var response = new AtomicReference<ValidateMerchantApiKeyResponse>();
    var error = new AtomicReference<Throwable>();

    service.validateMerchantApiKey(
        ValidateMerchantApiKeyRequest.newBuilder().setSecret(syntheticSecret).build(), observer(response, error));

    assertThat(error.get()).isNull();
    assertThat(response.get().getActive()).isTrue();
    assertThat(response.get().getMerchantEligible()).isTrue();
    assertThat(response.get().getKeycloakSubject()).isEqualTo("merchant-subject");
    verify(apiKeys).validateKey(syntheticSecret);
  }

  @Test
  void revokedKeysDoNotRevealMerchantIdentity() {
    when(apiKeys.validateKey(anyString())).thenReturn(Optional.of(new ValidatedMerchantApiKey(
        UUID.randomUUID(), UUID.randomUUID(), "merchant-subject", "zn_live_fakeprefix", false, true, true)));
    var response = new AtomicReference<ValidateMerchantApiKeyResponse>();
    var error = new AtomicReference<Throwable>();

    service.validateMerchantApiKey(ValidateMerchantApiKeyRequest.newBuilder().setSecret("synthetic-revoked").build(),
        observer(response, error));

    assertThat(error.get()).isNull();
    assertThat(response.get().getActive()).isFalse();
    assertThat(response.get().getRevoked()).isTrue();
    assertThat(response.get().getKeycloakSubject()).isEmpty();
  }

  @Test
  void ineligibleMerchantIsDistinguishedFromRevokedKeyWithoutRevealingSubject() {
    when(apiKeys.validateKey(anyString())).thenReturn(Optional.of(new ValidatedMerchantApiKey(
        UUID.randomUUID(), UUID.randomUUID(), "merchant-subject", "zn_live_fakeprefix", false, false, false)));
    var response = new AtomicReference<ValidateMerchantApiKeyResponse>();
    var error = new AtomicReference<Throwable>();

    service.validateMerchantApiKey(ValidateMerchantApiKeyRequest.newBuilder().setSecret("synthetic-ineligible").build(),
        observer(response, error));

    assertThat(error.get()).isNull();
    assertThat(response.get().getActive()).isFalse();
    assertThat(response.get().getRevoked()).isFalse();
    assertThat(response.get().getMerchantEligible()).isFalse();
    assertThat(response.get().getKeycloakSubject()).isEmpty();
  }

  @Test
  void unknownKeysReturnNotFoundWithoutEchoingTheSuppliedSecret() {
    when(apiKeys.validateKey(anyString())).thenReturn(Optional.empty());
    var response = new AtomicReference<ValidateMerchantApiKeyResponse>();
    var error = new AtomicReference<Throwable>();

    service.validateMerchantApiKey(ValidateMerchantApiKeyRequest.newBuilder().setSecret("synthetic-invalid").build(),
        observer(response, error));

    assertThat(response.get()).isNull();
    assertThat(Status.fromThrowable(error.get()).getCode()).isEqualTo(Status.Code.NOT_FOUND);
    assertThat(Status.fromThrowable(error.get()).getDescription()).doesNotContain("synthetic-invalid");
  }

  private IdentityPartnerGrpcService service() {
    var grpc = new IdentityPartnerGrpcService(mock(CourierProfileService.class), mock(JdbcTemplate.class));
    grpc.setMerchantApiKeys(apiKeys);
    return grpc;
  }

  private static StreamObserver<ValidateMerchantApiKeyResponse> observer(
      AtomicReference<ValidateMerchantApiKeyResponse> response, AtomicReference<Throwable> error) {
    return new StreamObserver<>() {
      @Override public void onNext(ValidateMerchantApiKeyResponse value) { response.set(value); }
      @Override public void onError(Throwable value) { error.set(value); }
      @Override public void onCompleted() { }
    };
  }
}
