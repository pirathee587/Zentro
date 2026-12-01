package com.zentro.notificationintegration.webhook.service;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.*;

import com.zentro.notificationintegration.webhook.client.IdentityMerchantClient;
import com.zentro.notificationintegration.webhook.client.WebhookHttpSender;
import com.zentro.notificationintegration.webhook.client.WebhookSendResult;
import com.zentro.notificationintegration.webhook.config.WebhookProperties;
import com.zentro.notificationintegration.webhook.entity.WebhookSubscription;
import com.zentro.notificationintegration.webhook.repository.WebhookSubscriptionRepository;
import com.zentro.notificationintegration.webhook.security.WebhookSecretCipher;
import com.zentro.notificationintegration.webhook.security.WebhookSigner;
import com.zentro.notificationintegration.webhook.validation.WebhookUrlValidator;
import java.net.URI;
import java.time.OffsetDateTime;
import java.util.Optional;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.mockito.ArgumentCaptor;

class WebhookVerificationServiceTest {
  @Test
  void signsIndependentTestEventAndRecordsOnlyTheSafeResult() {
    var subscriptions = mock(WebhookSubscriptionRepository.class);
    var identity = mock(IdentityMerchantClient.class);
    var validator = mock(WebhookUrlValidator.class);
    var cipher = mock(WebhookSecretCipher.class);
    var signer = new WebhookSigner();
    var sender = mock(WebhookHttpSender.class);
    var properties = new WebhookProperties(true,false,"","fixture",null,null,null);
    var service = new WebhookVerificationService(subscriptions,identity,validator,cipher,signer,sender,properties);
    var now = OffsetDateTime.now();
    var id = UUID.randomUUID();
    var url = URI.create("https://merchant.example.test/receive");
    var config = new WebhookSubscription(id,"merchant",url.toString(),"encrypted","prefix",true,now,now);
    var verified = new WebhookSubscription(id,"merchant",url.toString(),"encrypted","prefix",true,now,now,"VERIFIED",now,204);
    when(subscriptions.findActiveByMerchant("merchant")).thenReturn(Optional.of(config));
    when(subscriptions.startVerification(config)).thenReturn(Optional.of(now));
    when(validator.validate(url.toString())).thenReturn(url);
    when(cipher.decrypt("encrypted","merchant")).thenReturn("synthetic-key");
    when(sender.send(any())).thenReturn(WebhookSendResult.response(204));
    when(subscriptions.finishVerification(config,now,204)).thenReturn(true);
    when(subscriptions.findByMerchant("merchant")).thenReturn(Optional.of(verified));

    assertThat(service.test("merchant","synthetic-token").verificationStatus()).isEqualTo("VERIFIED");
    var capture = ArgumentCaptor.forClass(WebhookHttpSender.SignedRequest.class);
    verify(sender).send(capture.capture());
    var signed = capture.getValue();
    assertThat(signed.eventType()).isEqualTo("webhook.test");
    assertThat(signed.signature()).isEqualTo(signer.sign("synthetic-key",signed.timestamp(),signed.body()));
    assertThat(signed.body()).contains(signed.eventId(), "\"test\":true").doesNotContain("synthetic-key");
  }
}
