package com.zentro.identitypartner.merchant.service;

import static org.assertj.core.api.Assertions.assertThat;

import com.zentro.identitypartner.merchant.dto.MerchantApiKeyMetadata;
import com.zentro.identitypartner.user.service.UserProfileService;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.time.temporal.ChronoUnit;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.security.oauth2.jwt.JwtDecoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

/**
 * API key dates on a real PostgreSQL (Testcontainers, Flyway migrations): rotating an active key keeps its creation
 * date, while a key issued after a revocation is a new key with its own creation date. Skipped without Docker.
 */
@SpringBootTest
@Testcontainers(disabledWithoutDocker = true)
class MerchantApiKeyDatesPostgresIntegrationTest {
  private static final OffsetDateTime ORIGINAL = OffsetDateTime.of(2026, 11, 23, 8, 0, 0, 0, ZoneOffset.UTC);

  @Container
  static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

  @DynamicPropertySource
  static void properties(DynamicPropertyRegistry registry) {
    registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
    registry.add("spring.datasource.username", POSTGRES::getUsername);
    registry.add("spring.datasource.password", POSTGRES::getPassword);
    registry.add("zentro.security.issuer-uri", () -> "http://localhost:8180/realms/zentro");
    registry.add("zentro.security.audience", () -> "zentro-api");
    registry.add("grpc.server.enabled", () -> "false");
  }

  @Autowired MerchantApiKeyService keys;
  @Autowired UserProfileService profiles;
  @Autowired JdbcTemplate jdbc;
  @MockitoBean JwtDecoder jwtDecoder;

  private Jwt approvedMerchant() {
    String subject = "kc-" + UUID.randomUUID();
    Jwt jwt = Jwt.withTokenValue("token-" + subject).header("alg", "RS256").subject(subject)
        .issuedAt(Instant.now()).expiresAt(Instant.now().plusSeconds(300))
        .claim("email", subject + "@merchant.example").claim("name", "Key Dates Test")
        .claim("realm_access", Map.of("roles", List.of("MERCHANT"))).build();
    UUID userId = profiles.current(jwt).id();
    jdbc.update("""
        INSERT INTO identity.merchant_application
            (app_user_id, business_name, business_reg_no, contact_phone, status, reviewed_by_subject, reviewed_at)
        VALUES (?, 'Key Dates Store', ?, '0771234567', 'APPROVED', 'kc-reviewer', now())
        """, userId, "REG-" + subject);
    return jwt;
  }

  private void backdate(Jwt jwt) {
    jdbc.update("""
        UPDATE identity.merchant_api_key k SET created_at = ?, rotated_at = ?
          FROM identity.app_user u WHERE u.id = k.app_user_id AND u.keycloak_subject = ?
        """, ORIGINAL, ORIGINAL, jwt.getSubject());
  }

  @Test
  void rotationKeepsTheCreationDateAndRecordsTheRotation() {
    Jwt merchant = approvedMerchant();
    keys.issueOrRotate(merchant);
    backdate(merchant);

    MerchantApiKeyMetadata rotated = keys.issueOrRotate(merchant).credential();

    assertThat(rotated.createdAt()).isAtSameInstantAs(ORIGINAL);
    assertThat(rotated.rotatedAt()).isCloseTo(OffsetDateTime.now(), org.assertj.core.api.Assertions.within(1, ChronoUnit.MINUTES));
    assertThat(keys.current(merchant).createdAt()).isAtSameInstantAs(ORIGINAL);
  }

  @Test
  void aKeyIssuedAfterRevocationGetsItsOwnCreationDate() {
    Jwt merchant = approvedMerchant();
    keys.issueOrRotate(merchant);
    backdate(merchant);
    keys.revoke(merchant);

    MerchantApiKeyMetadata fresh = keys.issueOrRotate(merchant).credential();

    assertThat(fresh.active()).isTrue();
    assertThat(fresh.revokedAt()).isNull();
    assertThat(fresh.createdAt()).isAfter(ORIGINAL)
        .isCloseTo(OffsetDateTime.now(), org.assertj.core.api.Assertions.within(1, ChronoUnit.MINUTES));
    assertThat(keys.current(merchant).createdAt()).isAtSameInstantAs(fresh.createdAt());
  }
}
