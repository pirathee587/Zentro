package com.zentro.notificationintegration.integration;

import static org.assertj.core.api.Assertions.assertThat;

import java.sql.DriverManager;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;

@Testcontainers(disabledWithoutDocker = true)
class WebhookSchemaUpgradeTest {
  @Container
  static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

  @Test
  void preservesExistingSubscriptionDeliveryAndReplayWhenUpgradingToVerification() throws Exception {
    var config = Flyway.configure().dataSource(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword())
        .schemas("notification").defaultSchema("notification");
    config.target("8").load().migrate();
    try (var db = DriverManager.getConnection(POSTGRES.getJdbcUrl(), POSTGRES.getUsername(), POSTGRES.getPassword());
         var sql = db.createStatement()) {
      sql.executeUpdate("""
          INSERT INTO notification.webhook_subscription (merchant_id,url,secret_ciphertext)
          VALUES ('synthetic-merchant','https://fixture.example.test/webhooks','synthetic-ciphertext')
          """);
      sql.executeUpdate("""
          INSERT INTO notification.webhook_delivery
            (subscription_id,event_id,event_type,parcel_id,payload,payload_sha256,status,attempts)
          SELECT id,gen_random_uuid(),'parcel.created',gen_random_uuid(),'{}',repeat('0',64),'FAILED',3
          FROM notification.webhook_subscription WHERE merchant_id='synthetic-merchant'
          """);
      sql.executeUpdate("""
          INSERT INTO notification.webhook_delivery_replay (delivery_id,dispatcher_subject)
          SELECT id,'synthetic-dispatcher' FROM notification.webhook_delivery
          """);

      config.target("9").load().migrate();
      try (var rows = sql.executeQuery("""
          SELECT s.verification_status,s.verification_attempted_at,s.verification_http_status,
                 s.active,d.attempts,d.status,r.dispatcher_subject,r.actor_role
          FROM notification.webhook_subscription s
          JOIN notification.webhook_delivery d ON d.subscription_id=s.id
          JOIN notification.webhook_delivery_replay r ON r.delivery_id=d.id
          WHERE s.merchant_id='synthetic-merchant'
          """)) {
        assertThat(rows.next()).isTrue();
        assertThat(rows.getString("verification_status")).isEqualTo("UNVERIFIED");
        assertThat(rows.getObject("verification_attempted_at")).isNull();
        assertThat(rows.getObject("verification_http_status")).isNull();
        assertThat(rows.getBoolean("active")).isTrue();
        assertThat(rows.getInt("attempts")).isEqualTo(3);
        assertThat(rows.getString("status")).isEqualTo("FAILED");
        assertThat(rows.getString("dispatcher_subject")).isEqualTo("synthetic-dispatcher");
        assertThat(rows.getString("actor_role")).isEqualTo("DISPATCHER");
        assertThat(rows.next()).isFalse();
      }
    }
  }
}
