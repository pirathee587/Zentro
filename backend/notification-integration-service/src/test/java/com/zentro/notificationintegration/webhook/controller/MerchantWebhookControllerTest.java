package com.zentro.notificationintegration.webhook.controller;

import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.security.test.web.servlet.request.SecurityMockMvcRequestPostProcessors.jwt;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.zentro.notificationintegration.webhook.dto.response.WebhookDeliveryPage;
import com.zentro.notificationintegration.webhook.exception.WebhookExceptionHandler;
import com.zentro.notificationintegration.webhook.entity.WebhookDeliveryStatus;
import com.zentro.notificationintegration.webhook.service.WebhookSubscriptionService;
import com.zentro.security.config.ZentroSecurityAutoConfiguration;
import java.util.List;
import java.util.Optional;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.context.annotation.Import;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.request.RequestPostProcessor;

@WebMvcTest(controllers = MerchantWebhookController.class)
@Import({ZentroSecurityAutoConfiguration.class, WebhookExceptionHandler.class})
@TestPropertySource(properties = {
    "zentro.security.issuer-uri=http://localhost:8180/realms/zentro",
    "zentro.security.audience=zentro-api"
})
class MerchantWebhookControllerTest {
  private static final String PATH = "/api/v1/merchant/webhooks";

  @Autowired MockMvc mvc;
  @MockitoBean WebhookSubscriptionService service;
  @MockitoBean com.zentro.notificationintegration.webhook.service.WebhookVerificationService verification;
  @MockitoBean com.zentro.notificationintegration.webhook.service.WebhookReplayService replay;
  @MockitoBean com.zentro.notificationintegration.webhook.config.WebhookProperties properties;
  @MockitoBean JwtDecoder jwtDecoder;

  @Test
  @DisplayName("Webhook configuration requires authentication")
  void anonymousRequestIsUnauthorized() throws Exception {
    mvc.perform(get(PATH)).andExpect(status().isUnauthorized());
    verifyNoInteractions(service);
  }

  @Test
  @DisplayName("Webhook configuration requires MERCHANT role")
  void nonMerchantRoleIsForbidden() throws Exception {
    mvc.perform(get(PATH).with(jwt().jwt(jwt -> jwt.subject("customer-1"))
            .authorities(new SimpleGrantedAuthority("ROLE_CUSTOMER"))))
        .andExpect(status().isForbidden());
    verifyNoInteractions(service);
  }

  @Test
  @DisplayName("A merchant's token subject scopes configuration and missing configuration remains 404")
  void readsConfigurationForTokenSubjectOnly() throws Exception {
    when(service.find("merchant-1")).thenReturn(Optional.empty());

    mvc.perform(get(PATH).with(merchant("merchant-1")))
        .andExpect(status().isNotFound())
        .andExpect(jsonPath("$.code").value("WEBHOOK_NOT_FOUND"));

    verify(service).find("merchant-1");
  }

  @Test
  @DisplayName("Delivery history is requested only for the authenticated merchant subject")
  void deliveryHistoryUsesTokenSubject() throws Exception {
    when(service.deliveries("merchant-1", 0, 20)).thenReturn(new WebhookDeliveryPage(List.of(), 0, 20, 0));

    mvc.perform(get(PATH + "/deliveries").with(merchant("merchant-1")))
        .andExpect(status().isOk())
        .andExpect(jsonPath("$.items").isEmpty())
        .andExpect(jsonPath("$.total").value(0));

    verify(service).deliveries("merchant-1", 0, 20);
  }

  @Test
  void statusFilterKeepsTheAuthenticatedMerchantScope() throws Exception {
    when(service.deliveries("merchant-1",1,20,WebhookDeliveryStatus.FAILED))
        .thenReturn(new WebhookDeliveryPage(List.of(),1,20,0));
    mvc.perform(get(PATH + "/deliveries").param("page","1").param("status","FAILED")
        .param("merchantId","merchant-2").with(merchant("merchant-1")))
        .andExpect(status().isOk()).andExpect(jsonPath("$.total").value(0));
    verify(service).deliveries("merchant-1",1,20,WebhookDeliveryStatus.FAILED);
  }

  @Test
  void enablingUsesTheAuthenticatedMerchantAndReturnsNoSecret() throws Exception {
    mvc.perform(post(PATH + "/enable").with(merchant("merchant-1")))
        .andExpect(status().isNoContent());
    verify(service).enable(org.mockito.ArgumentMatchers.eq("merchant-1"), org.mockito.ArgumentMatchers.anyString());
  }

  @Test
  void sendsTestForTheAuthenticatedMerchantWithoutCachingTheResponse() throws Exception {
    mvc.perform(post(PATH + "/test").with(merchant("merchant-1")))
        .andExpect(status().isOk())
        .andExpect(org.springframework.test.web.servlet.result.MockMvcResultMatchers.header()
            .string("Cache-Control","no-store"));
    verify(verification).test(org.mockito.ArgumentMatchers.eq("merchant-1"),org.mockito.ArgumentMatchers.anyString());
  }

  @Test
  void merchantRetryDoesNotDiscloseAnotherMerchantsDelivery() throws Exception {
    var delivery = java.util.UUID.randomUUID();
    when(properties.enabled()).thenReturn(true);
    when(replay.replayForMerchant(delivery,"merchant-1")).thenReturn(
        com.zentro.notificationintegration.webhook.repository.WebhookDeliveryRepository.ReplayResult.NOT_FOUND);
    mvc.perform(post(PATH + "/deliveries/" + delivery + "/retry").with(merchant("merchant-1")))
        .andExpect(status().isNotFound());
    verify(replay).replayForMerchant(delivery,"merchant-1");
  }

  private static RequestPostProcessor merchant(String subject) {
    return jwt().jwt(jwt -> jwt.subject(subject)).authorities(new SimpleGrantedAuthority("ROLE_MERCHANT"));
  }
}
