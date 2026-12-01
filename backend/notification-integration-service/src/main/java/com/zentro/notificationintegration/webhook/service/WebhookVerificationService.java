package com.zentro.notificationintegration.webhook.service;

import com.zentro.notificationintegration.webhook.client.IdentityMerchantClient;
import com.zentro.notificationintegration.webhook.client.WebhookHttpSender;
import com.zentro.notificationintegration.webhook.client.WebhookHttpSender.SignedRequest;
import com.zentro.notificationintegration.webhook.dto.response.WebhookSubscriptionResponse;
import com.zentro.notificationintegration.webhook.exception.WebhookNotFoundException;
import com.zentro.notificationintegration.webhook.repository.WebhookSubscriptionRepository;
import com.zentro.notificationintegration.webhook.security.WebhookSecretCipher;
import com.zentro.notificationintegration.webhook.security.WebhookSigner;
import com.zentro.notificationintegration.webhook.validation.WebhookUrlValidator;
import com.zentro.notificationintegration.webhook.config.WebhookProperties;
import com.zentro.notificationintegration.webhook.exception.InvalidWebhookUrlException;
import com.zentro.notificationintegration.webhook.exception.WebhookSecretException;
import com.zentro.notificationintegration.webhook.exception.WebhooksUnavailableException;
import java.time.Instant;
import java.util.UUID;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
public class WebhookVerificationService {
  private final WebhookSubscriptionRepository subscriptions;
  private final IdentityMerchantClient identity;
  private final WebhookUrlValidator validator;
  private final WebhookSecretCipher cipher;
  private final WebhookSigner signer;
  private final WebhookHttpSender sender;
  private final WebhookProperties properties;

  public WebhookVerificationService(WebhookSubscriptionRepository subscriptions,IdentityMerchantClient identity,
      WebhookUrlValidator validator,WebhookSecretCipher cipher,WebhookSigner signer,WebhookHttpSender sender,
      WebhookProperties properties) {
    this.subscriptions = subscriptions;
    this.identity = identity;
    this.validator = validator;
    this.cipher = cipher;
    this.signer = signer;
    this.sender = sender;
    this.properties = properties;
  }

  public WebhookSubscriptionResponse test(String merchant, String bearer) {
    identity.requireApprovedMerchant(bearer);
    if (!properties.enabled())
      throw new WebhooksUnavailableException("Webhook delivery is unavailable.");
    var config = subscriptions.findActiveByMerchant(merchant)
        .orElseThrow(() -> new WebhookNotFoundException("Enable the endpoint before sending a test event."));
    var attempt = subscriptions.startVerification(config).orElseThrow(() ->
        new ResponseStatusException(HttpStatus.TOO_MANY_REQUESTS,"Wait before sending another test event."));
    Integer responseCode = null;
    try {
      var url = validator.validate(config.url());
      var secret = cipher.decrypt(config.secretCiphertext(),merchant);
      String id = UUID.randomUUID().toString();
      long timestamp = Instant.now().getEpochSecond();
      String body = """
          {"eventId":"%s","eventType":"webhook.test","occurredAt":"%s","payload":{"test":true}}
          """.formatted(id,Instant.ofEpochSecond(timestamp)).strip();
      responseCode = sender.send(new SignedRequest(url,id,"webhook.test",timestamp,
          signer.sign(secret,timestamp,body),body)).status();
    } catch (InvalidWebhookUrlException
        | WebhookSecretException
        | WebhooksUnavailableException unavailable) {
      // Report the safe verification outcome without returning the resolved host, body or credential.
    }
    if (!subscriptions.finishVerification(config,attempt,responseCode))
      throw new ResponseStatusException(HttpStatus.CONFLICT,"Endpoint changed during the test.");
    return subscriptions.findByMerchant(merchant).map(WebhookSubscriptionResponse::from).orElseThrow();
  }
}
