package com.zentro.notificationintegration.integration;

import static org.assertj.core.api.Assertions.*;
import static org.awaitility.Awaitility.await;
import static org.mockito.Mockito.*;
import com.zentro.notificationintegration.inbox.*;
import com.zentro.notificationintegration.webhook.client.IdentityPartnerGrpcClient;
import java.time.*;
import java.util.*;
import java.util.concurrent.*;
import org.apache.kafka.clients.admin.Admin;
import org.apache.kafka.clients.admin.AdminClientConfig;
import org.apache.kafka.clients.admin.NewTopic;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.TestConfiguration;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.context.annotation.*;
import org.springframework.kafka.config.TopicBuilder;
import org.springframework.kafka.support.SendResult;
import org.springframework.test.context.TestPropertySource;

@TestPropertySource(properties={"zentro.inbox.consumer.enabled=true","spring.kafka.producer.properties[delivery.timeout.ms]=90000",
    "spring.kafka.producer.properties[request.timeout.ms]=10000"})
@Import(InboxKafkaIntegrationTest.Topics.class)
class InboxKafkaIntegrationTest extends AbstractNotificationIntegrationTest {
  @MockitoBean IdentityPartnerGrpcClient identities;
  @MockitoBean NotificationAssignmentClient assignments;
  @Autowired InboxRepository inbox;
  @TestConfiguration static class Topics {
    @Bean NewTopic inboxParcel() {return TopicBuilder.name("notification.parcel").partitions(1).replicas(1).build();}
    @Bean NewTopic inboxAssignment() {return TopicBuilder.name("notification.assignment").partitions(1).replicas(1).build();}
    @Bean NewTopic inboxProof() {return TopicBuilder.name("notification.proof").partitions(1).replicas(1).build();}
  }
  String body(UUID id,String owner) throws Exception {
    return objectMapper.writeValueAsString(Map.of("eventId",id,"eventType","notification.parcel",
        "aggregateId",UUID.randomUUID(),"occurredAt",OffsetDateTime.now().toString(),
        "payload",Map.of("status","CREATED","customerSubject",owner)));
  }
  @Test void directoryOutageRetriesWithoutLossAndKafkaDuplicatesStayUnique() throws Exception {
    String owner=UUID.randomUUID().toString(); UUID id=UUID.randomUUID();
    when(identities.notificationRecipients(true,null)).thenThrow(new IllegalStateException("synthetic outage"));
    String event=body(id,owner);
    kafka.send("notification.parcel",id.toString(),event).get(30,TimeUnit.SECONDS);
    await().atMost(Duration.ofSeconds(30)).untilAsserted(()->verify(identities,atLeastOnce()).notificationRecipients(true,null));
    assertThat(inbox.summary(owner,"CUSTOMER").total()).isZero();
    doReturn(List.of("dispatcher")).when(identities).notificationRecipients(true,null);
    await().atMost(Duration.ofSeconds(30)).until(()->inbox.summary(owner,"CUSTOMER").total()==1);
    kafka.send("notification.parcel",id.toString(),event).get(30,TimeUnit.SECONDS);
    UUID barrier=UUID.randomUUID(); String other=UUID.randomUUID().toString();
    kafka.send("notification.parcel",barrier.toString(),body(barrier,other)).get(30,TimeUnit.SECONDS);
    await().atMost(Duration.ofSeconds(30)).until(()->inbox.summary(other,"CUSTOMER").total()==1);
    assertThat(inbox.summary(owner,"CUSTOMER").total()).isEqualTo(1);
  }

  @Test void observesEarningsTopicCreatedByProducerWithMultiplePartitions() throws Exception {
    String topic = "notification.earnings";
    UUID event = UUID.randomUUID();
    String courier = UUID.randomUUID().toString();
    try (var admin = Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG, KAFKA.getBootstrapServers()))) {
      admin.createTopics(List.of(new NewTopic(topic, 3, (short) 1))).all().get(30, TimeUnit.SECONDS);
    }
    awaitBrokerServes(topic);
    String payload = objectMapper.writeValueAsString(Map.of("eventId", event, "eventType", topic,
        "aggregateId", UUID.randomUUID(), "occurredAt", OffsetDateTime.now().toString(),
        "payload", Map.of("kind", "PAYOUT_RECORDED", "courierSubject", courier)));
    kafka.send(topic, 2, event.toString(), payload).get(30, TimeUnit.SECONDS);
    await().atMost(Duration.ofSeconds(45)).untilAsserted(() ->
        assertThat(inbox.list(courier, "COURIER", 0)).extracting(InboxRepository.Item::type)
            .containsExactly("PAYOUT_RECORDED"));
  }

  @Test void disposableBrokerRestartRecoversPendingPublication() throws Exception {
    doReturn(List.of("dispatcher")).when(identities).notificationRecipients(true,null);
    String owner=UUID.randomUUID().toString(); UUID id=UUID.randomUUID();
    UUID warmup=UUID.randomUUID();
    kafka.send("notification.parcel",warmup.toString(),body(warmup,"warmup")).get(30,TimeUnit.SECONDS);
    var docker=org.testcontainers.DockerClientFactory.instance().client();
    String endpoint=brokerHostPort(), event=body(id,owner);
    // Publish from another thread. Once no broker is reachable, kafka-clients 4.x rebootstraps and drops cached
    // topic metadata; a send issued after that blocks its caller (max.block.ms) until metadata returns. On the
    // thread that restarts the broker that send could never finish ("Send failed" after 60 s). Either way the
    // record is a publication pending on the outage: queued with cached metadata, or waiting for metadata.
    var publisher=Executors.newSingleThreadExecutor();
    try {
      docker.stopContainerCmd(KAFKA.getContainerId()).withTimeout(1).exec();
      assertThat(KAFKA.isRunning()).isFalse();
      var requested=new CountDownLatch(1);
      CompletableFuture<SendResult<String,String>> pending=CompletableFuture.supplyAsync(()->{
        requested.countDown();
        return kafka.send("notification.parcel",id.toString(),event);
      },publisher).thenCompose(sent->sent);
      assertThat(requested.await(10,TimeUnit.SECONDS)).isTrue();
      assertThat(pending).isNotDone();
      assertThat(inbox.summary(owner,"CUSTOMER").total()).isZero();
      docker.startContainerCmd(KAFKA.getContainerId()).exec();
      assertThat(brokerHostPort()).isEqualTo(endpoint);
      awaitBrokerServes("notification.parcel");
      pending.get(60,TimeUnit.SECONDS);
      await().atMost(Duration.ofSeconds(45)).until(()->inbox.summary(owner,"CUSTOMER").total()==1);
    } finally {
      publisher.shutdownNow();
      if(!KAFKA.isRunning()) {docker.startContainerCmd(KAFKA.getContainerId()).exec(); awaitBrokerServes("notification.parcel");}
    }
  }
  /** Host endpoint Docker currently publishes for the broker's client listener (read live, not Testcontainers' cache). */
  static String brokerHostPort() {
    var ports=org.testcontainers.DockerClientFactory.instance().client().inspectContainerCmd(KAFKA.getContainerId()).exec()
        .getNetworkSettings().getPorts().getBindings().get(com.github.dockerjava.api.model.ExposedPort.tcp(9093));
    // One host port, possibly published on both IPv4 and IPv6.
    var hostPorts=Arrays.stream(ports).map(com.github.dockerjava.api.model.Ports.Binding::getHostPortSpec).distinct().toList();
    assertThat(hostPorts).as("published broker port").hasSize(1);
    return hostPorts.get(0);
  }
  /** Bounded readiness: the restarted broker answers metadata for the topic on the unchanged bootstrap address. */
  static void awaitBrokerServes(String topic) {
    try(var admin=Admin.create(Map.of(AdminClientConfig.BOOTSTRAP_SERVERS_CONFIG,KAFKA.getBootstrapServers(),
        AdminClientConfig.REQUEST_TIMEOUT_MS_CONFIG,5000,AdminClientConfig.DEFAULT_API_TIMEOUT_MS_CONFIG,5000))) {
      await().atMost(Duration.ofSeconds(60)).pollInterval(Duration.ofMillis(500)).ignoreExceptions().until(()->
          admin.describeTopics(List.of(topic)).allTopicNames().get(5,TimeUnit.SECONDS).get(topic).partitions().stream()
              .allMatch(p->p.leader()!=null&&!p.leader().isEmpty()));
    }
  }
}
