package com.zentro.parcelpricing.parcel.controller;

import com.zentro.parcelpricing.parcel.dto.CreateMerchantOrderRequest;
import com.zentro.parcelpricing.parcel.dto.MerchantOrderResponse;
import com.zentro.parcelpricing.integration.IdentityMerchantClient;
import com.zentro.parcelpricing.parcel.service.MerchantOrderService;
import com.zentro.parcelpricing.parcel.service.MerchantOrderService.OrderResult;
import jakarta.validation.Valid;
import java.net.URI;
import java.util.List;
import java.util.UUID;
import java.time.YearMonth;
import java.time.format.DateTimeParseException;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

/**
 * Merchant-facing API for authorized merchant operations.
 * Requires ROLE_MERCHANT, validates merchant approval and active status with Identity,
 * safely handles duplicate external references, and strictly scopes operations to the authenticated merchant.
 */
@RestController
@RequestMapping("/api/v1/merchant/orders")
@PreAuthorize("hasRole('MERCHANT')")
public class MerchantOrderController {
  private final MerchantOrderService orderService;
  private final IdentityMerchantClient identityMerchantClient;

  public MerchantOrderController(
      MerchantOrderService orderService,
      IdentityMerchantClient identityMerchantClient) {
    this.orderService = orderService;
    this.identityMerchantClient = identityMerchantClient;
  }

  @PostMapping(consumes = MediaType.APPLICATION_JSON_VALUE, produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<MerchantOrderResponse> create(
      Authentication authentication,
      @Valid @RequestBody CreateMerchantOrderRequest request) {
    String merchantId = getMerchantSubject(authentication);
    identityMerchantClient.requireApprovedMerchantAuthentication(authentication);

    OrderResult result = orderService.createOrder(merchantId, request);
    MerchantOrderResponse body = result.order();

    if (!result.created()) {
      return ResponseEntity.ok(body);
    }
    return ResponseEntity.created(URI.create("/api/v1/merchant/orders/" + body.id())).body(body);
  }

  @GetMapping(value = "/{id}", produces = MediaType.APPLICATION_JSON_VALUE)
  public ResponseEntity<MerchantOrderResponse> getById(
      Authentication authentication,
      @PathVariable("id") UUID id) {
    String merchantId = getMerchantSubject(authentication);
    identityMerchantClient.requireApprovedMerchantAuthentication(authentication);

    return orderService.findById(id, merchantId)
        .map(ResponseEntity::ok)
        .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Order not found."));
  }

  @GetMapping(produces = MediaType.APPLICATION_JSON_VALUE)
  public List<MerchantOrderResponse> list(
      Authentication authentication,
      @RequestParam(name = "limit", defaultValue = "50") int limit) {
    String merchantId = getMerchantSubject(authentication);
    identityMerchantClient.requireApprovedMerchantAuthentication(authentication);

    int clampedLimit = Math.min(Math.max(limit, 1), 100);
    return orderService.listByMerchant(merchantId, clampedLimit);
  }

  @GetMapping(value = "/summary", produces = MediaType.APPLICATION_JSON_VALUE)
  public MerchantOrderService.OrderSummary summary(Authentication authentication) {
    String merchantId = getMerchantSubject(authentication);
    identityMerchantClient.requireApprovedMerchantAuthentication(authentication);
    return orderService.summary(merchantId);
  }

  @GetMapping(value = "/billing", produces = MediaType.APPLICATION_JSON_VALUE)
  public MerchantOrderService.BillingSummary billing(Authentication authentication,
      @RequestParam(name = "month") String month) {
    String merchantId = getMerchantSubject(authentication);
    identityMerchantClient.requireApprovedMerchantAuthentication(authentication);
    try {
      return orderService.billingSummary(merchantId, YearMonth.parse(month));
    } catch (DateTimeParseException ex) {
      throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Month must use YYYY-MM format.");
    }
  }

  private static String getMerchantSubject(Authentication authentication) {
    String subject = authentication != null && authentication.getPrincipal() instanceof Jwt jwt
        ? jwt.getSubject()
        : authentication != null && authentication.getPrincipal() instanceof IdentityMerchantClient.MerchantApiKeyPrincipal key
            ? key.keycloakSubject() : null;
    if (subject == null || subject.isBlank()) {
      throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "The access token has no subject.");
    }
    return subject;
  }
}
