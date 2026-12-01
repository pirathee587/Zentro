package com.zentro.dispatchcourier.courier.repository;

import com.zentro.security.observability.PropagationContext;
import com.zentro.security.observability.PropagationMetadata;
import com.zentro.dispatchcourier.courier.dto.SubmitProofRequest;
import com.zentro.dispatchcourier.courier.dto.ProofResponse;
import com.zentro.dispatchcourier.courier.entity.ProofOfDelivery;
import com.zentro.dispatchcourier.exception.ProofException;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

@Repository
public class ProofRepository {
  private PropagationContext propagation = PropagationContext.noop();
  @org.springframework.beans.factory.annotation.Autowired(required = false)
  public void setPropagation(PropagationContext propagation) { this.propagation = propagation; }

  public record DeliverySummary(UUID parcelId, UUID courierId, Instant assignedAt,
      UUID proofId, String completionState, String assignmentStatus, Instant respondedAt, String rejectionReason,
      String trackingRef, String parcelStatus, DeliveryRecipient recipient, DeliveryParcel parcel) {
    public DeliverySummary(UUID parcelId, UUID courierId, Instant assignedAt, UUID proofId, String completionState,
        String assignmentStatus, Instant respondedAt, String rejectionReason) {
      this(parcelId, courierId, assignedAt, proofId, completionState, assignmentStatus, respondedAt, rejectionReason,
          null, null, null, null);
    }
    public DeliverySummary(UUID parcelId, UUID courierId, Instant assignedAt, UUID proofId, String completionState) {
      this(parcelId, courierId, assignedAt, proofId, completionState, "PENDING_ACCEPTANCE", null, null);
    }
  }
  public record DeliveryRecipient(String name, String phone, String address, String city) {}
  public record DeliveryParcel(String weightKg, String size, String category) {}
  public record Submission(ProofOfDelivery proof, boolean created) {}
  public record Claim(UUID proofId, UUID parcelId, UUID leaseToken, int attempts, PropagationMetadata propagation) {
    public Claim(UUID proofId, UUID parcelId, UUID leaseToken, int attempts) {
      this(proofId, parcelId, leaseToken, attempts, new PropagationMetadata(proofId.toString(), null, null));
    }
  }
  private final JdbcTemplate jdbc;
  public ProofRepository(JdbcTemplate jdbc) { this.jdbc = jdbc; }

  public List<DeliverySummary> deliveries(UUID profileId, UUID userId) {
    return jdbc.query("""
        SELECT a.parcel_id, a.courier_profile_id, a.assigned_at,
               a.assignment_status, a.responded_at, a.rejection_reason,
               p.id AS proof_id, p.completion_state
        FROM dispatch.delivery_assignment a LEFT JOIN dispatch.proof_of_delivery p ON p.parcel_id = a.parcel_id
        WHERE a.courier_profile_id = ? AND a.courier_user_id = ? ORDER BY a.assigned_at DESC, a.parcel_id
        """, (row, index) -> new DeliverySummary(row.getObject("parcel_id", UUID.class),
        row.getObject("courier_profile_id", UUID.class), instant(row, "assigned_at"),
        row.getObject("proof_id", UUID.class), row.getString("completion_state"),
        row.getString("assignment_status"), instant(row, "responded_at"), row.getString("rejection_reason")),
        profileId, userId);
  }

  public record FormerAssignment(UUID auditId, UUID parcelId, String outcome, Instant changedAt) {}

  public List<FormerAssignment> formerAssignments(UUID profileId, int offset) {
    return jdbc.query("""
        SELECT audit_id, parcel_id, action, occurred_at
        FROM dispatch.assignment_audit
        WHERE old_courier_profile_id = ? AND action IN ('REASSIGNED', 'CANCELLED')
        ORDER BY occurred_at DESC, audit_id DESC
        LIMIT 100 OFFSET ?
        """, (row, index) -> new FormerAssignment(row.getObject("audit_id", UUID.class),
        row.getObject("parcel_id", UUID.class), row.getString("action"), instant(row, "occurred_at")),
        profileId, offset);
  }

  public record HistoricalProofRevision(UUID revisionId, UUID proofId, UUID parcelId, int revisionNo,
      String recipientName, String notes, String proofReference, Instant submittedAt,
      String reviewStatus, String rejectionReason, String completionState, Instant completedAt) {}

  public List<HistoricalProofRevision> historicalProofs(UUID profileId, UUID userId, String subject, int offset) {
    return jdbc.query("""
        SELECT v.id AS revision_id, p.id AS proof_id, p.parcel_id, v.revision_no,
               coalesce(v.recipient_name, p.recipient_name) AS recipient_name,
               CASE WHEN v.recipient_name IS NULL THEN p.notes ELSE v.notes END AS notes,
               coalesce(v.proof_reference, p.proof_reference) AS proof_reference,
               v.submitted_at, r.decision, r.rejection_reason,
               p.completion_state, p.completed_at
        FROM dispatch.proof_revision v
        JOIN dispatch.proof_of_delivery p ON p.id = v.proof_id
        LEFT JOIN dispatch.proof_review r ON r.revision_id = v.id
        WHERE (v.courier_profile_id = ? AND v.courier_user_id = ?)
           OR (v.courier_profile_id IS NULL AND v.submitted_by_subject = ?)
        ORDER BY v.submitted_at DESC, v.revision_no DESC, v.id DESC
        LIMIT 100 OFFSET ?
        """, (row, index) -> new HistoricalProofRevision(
        row.getObject("revision_id", UUID.class),
        row.getObject("proof_id", UUID.class),
        row.getObject("parcel_id", UUID.class),
        row.getInt("revision_no"),
        row.getString("recipient_name"),
        row.getString("notes"),
        row.getString("proof_reference"),
        instant(row, "submitted_at"),
        row.getString("decision"),
        row.getString("rejection_reason"),
        row.getString("completion_state"),
        instant(row, "completed_at")),
        profileId, userId, subject, offset);
  }

  public Optional<ProofOfDelivery> find(UUID parcelId) {
    return jdbc.query("SELECT * FROM dispatch.proof_of_delivery WHERE parcel_id = ?",
        (row, index) -> map(row), parcelId).stream().findFirst();
  }

  @Transactional
  public Submission saveOwned(UUID parcelId, UUID profileId, UUID userId, String subject,
      SubmitProofRequest request) {
    // SHARE conflicts with reassignment's UPDATE and cancellation's DELETE, while
    // permitting concurrent proof retries. Keep the lock through evidence commit.
    var owners = jdbc.query("""
        SELECT courier_profile_id, courier_user_id FROM dispatch.delivery_assignment
        WHERE parcel_id = ? FOR SHARE
        """, (row, index) -> List.of(row.getObject("courier_profile_id", UUID.class),
            row.getObject("courier_user_id", UUID.class)), parcelId);
    if (owners.isEmpty())
      throw new ProofException(404, "ASSIGNMENT_NOT_FOUND", "Delivery assignment not found.");
    if (!owners.get(0).equals(List.of(profileId, userId)))
      throw new ProofException(403, "DELIVERY_FORBIDDEN", "This delivery is not assigned to you.");
    return save(parcelId, subject, request);
  }

  @Transactional
  public Submission save(UUID parcelId, String subject, SubmitProofRequest request) {
    var metadata = propagation.capture();
    int created = jdbc.update("""
        INSERT INTO dispatch.proof_of_delivery
        (id, parcel_id, recipient_name, notes, proof_reference, submitted_by_subject, correlation_id, traceparent, tracestate)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (parcel_id) DO NOTHING
        """, UUID.randomUUID(), parcelId, request.recipientName(), request.notes(), request.proofReference(), subject, metadata.correlationId(), metadata.traceparent(), metadata.tracestate());
    ProofOfDelivery proof = find(parcelId).orElseThrow();
    if (!proof.sameEvidence(request))
      throw new ProofException(409, "PROOF_CONFLICT", "Proof is already recorded with different evidence. Refresh to view it.");
    return new Submission(proof, created == 1);
  }

  public Optional<ProofResponse> photoResponse(UUID proofId, String path) {
    return jdbc.query("""
        SELECT p.id, p.parcel_id, coalesce(v.recipient_name,p.recipient_name) AS recipient_name,
               CASE WHEN v.recipient_name IS NULL THEN p.notes ELSE v.notes END AS notes,
               coalesce(v.proof_reference,p.proof_reference) AS proof_reference,
               v.submitted_at, p.completion_state, p.completed_at, r.decision, r.rejection_reason
        FROM dispatch.proof_of_delivery p
        JOIN dispatch.proof_revision v ON v.proof_id=p.id
        JOIN dispatch.proof_review r ON r.revision_id=v.id
        WHERE p.id=? AND (CAST(? AS varchar) IS NULL OR v.object_path=?)
        ORDER BY v.revision_no DESC LIMIT 1
        """, (row, index) -> new ProofResponse(proofId, row.getObject("parcel_id", UUID.class),
        row.getString("recipient_name"), row.getString("notes"), row.getString("proof_reference"),
        instant(row,"submitted_at"), row.getString("completion_state"), instant(row,"completed_at"),
        row.getString("decision"), row.getString("rejection_reason")), proofId, path, path).stream().findFirst();
  }

  @Transactional
  public ProofOfDelivery lockPhotoAnchor(UUID parcelId, UUID profileId, UUID userId, String subject,
      SubmitProofRequest request) {
    var owners = jdbc.query("""
        SELECT courier_profile_id, courier_user_id, assignment_status
        FROM dispatch.delivery_assignment WHERE parcel_id=? FOR UPDATE
        """, (row,index) -> List.of(row.getObject(1,UUID.class), row.getObject(2,UUID.class), row.getString(3)), parcelId);
    if (owners.isEmpty() || !owners.getFirst().subList(0,2).equals(List.of(profileId,userId)))
      throw new ProofException(403,"DELIVERY_FORBIDDEN","This delivery is not assigned to you.");
    if (!"ACCEPTED".equals(owners.getFirst().get(2)))
      throw new ProofException(409,"ASSIGNMENT_NOT_ACCEPTED","Accept this assignment before submitting a photo.");

    var existing = jdbc.query("""
        SELECT * FROM dispatch.proof_of_delivery WHERE parcel_id=? FOR UPDATE
        """, (row, index) -> map(row), parcelId).stream().findFirst();
    if (existing.isEmpty()) return save(parcelId, subject, request).proof();

    var proof = existing.orElseThrow();
    if (!photoResponse(proof.id(), null).map(ProofResponse::reviewStatus).filter("REJECTED"::equals).isPresent())
      throw new ProofException(409,"PROOF_CONFLICT","This delivery already has a proof awaiting review or completion.");
    return proof;
  }

  /** One short transaction claims work. The lease survives restarts; HTTP runs after this commits. */
  @Transactional
  public Optional<Claim> claim(int maxAttempts) {
    jdbc.update("""
        UPDATE dispatch.proof_of_delivery SET completion_state = 'BLOCKED', last_error_code = 'RETRY_EXHAUSTED',
          lease_token = NULL WHERE completion_state = 'PENDING' AND attempts >= ? AND next_attempt_at <= now()
          AND NOT EXISTS (SELECT 1 FROM dispatch.proof_revision r WHERE r.proof_id = proof_of_delivery.id)
        """, maxAttempts);
    UUID token = UUID.randomUUID();
    return jdbc.query("""
        WITH candidate AS (
          SELECT p.id FROM dispatch.proof_of_delivery p
          WHERE completion_state = 'PENDING' AND next_attempt_at <= now() AND attempts < ?
            AND NOT EXISTS (SELECT 1 FROM dispatch.proof_revision r WHERE r.proof_id = p.id)
          ORDER BY next_attempt_at, id FOR UPDATE SKIP LOCKED LIMIT 1
        )
        UPDATE dispatch.proof_of_delivery p SET attempts = attempts + 1, lease_token = ?,
          next_attempt_at = now() + interval '60 seconds'
        FROM candidate c WHERE p.id = c.id RETURNING p.id, p.parcel_id, p.attempts, p.correlation_id, p.traceparent, p.tracestate
        """, (row, index) -> new Claim(row.getObject("id", UUID.class), row.getObject("parcel_id", UUID.class),
        token, row.getInt("attempts"), new PropagationMetadata(
            row.getString("correlation_id") == null ? row.getString("id") : row.getString("correlation_id"),
            row.getString("traceparent"), row.getString("tracestate"))), maxAttempts, token).stream().findFirst();
  }

  public void finish(Claim claim, String state, String errorCode, long delaySeconds) {
    jdbc.update("""
        UPDATE dispatch.proof_of_delivery SET completion_state = ?, last_error_code = ?, lease_token = NULL,
          completed_at = CASE WHEN ? = 'COMPLETED' THEN now() ELSE NULL END,
          next_attempt_at = now() + (? * interval '1 second')
        WHERE id = ? AND lease_token = ? AND completion_state = 'PENDING'
        """, state, errorCode, state, delaySeconds, claim.proofId(), claim.leaseToken());
  }

  private static ProofOfDelivery map(ResultSet row) throws SQLException {
    return new ProofOfDelivery(row.getObject("id", UUID.class), row.getObject("parcel_id", UUID.class),
        row.getString("recipient_name"), row.getString("notes"), row.getString("proof_reference"),
        row.getString("submitted_by_subject"), instant(row, "submitted_at"), row.getString("completion_state"),
        instant(row, "completed_at"));
  }
  private static Instant instant(ResultSet row, String column) throws SQLException {
    OffsetDateTime value = row.getObject(column, OffsetDateTime.class);
    return value == null ? null : value.toInstant();
  }
}
