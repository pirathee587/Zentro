package com.zentro.dispatchcourier.courier.service;

import com.zentro.dispatchcourier.courier.dto.ProofResponse;
import com.zentro.dispatchcourier.courier.dto.SubmitProofRequest;
import com.zentro.dispatchcourier.courier.repository.ProofRepository;
import com.zentro.dispatchcourier.dispatch.repository.AssignmentRepository;
import com.zentro.dispatchcourier.exception.ProofException;
import java.util.List;
import java.util.UUID;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.stereotype.Service;

@Service
public class ProofOfDeliveryService {
  private final IdentityCourierClient identity;
  private final AssignmentRepository assignments;
  private final ProofRepository proofs;
  private final ParcelStatusClient parcelStatusClient;

  public ProofOfDeliveryService(IdentityCourierClient identity, AssignmentRepository assignments, ProofRepository proofs) {
    this.identity = identity;
    this.assignments = assignments;
    this.proofs = proofs;
    this.parcelStatusClient = null;
  }

  @org.springframework.beans.factory.annotation.Autowired
  public ProofOfDeliveryService(IdentityCourierClient identity, AssignmentRepository assignments,
      ProofRepository proofs, org.springframework.beans.factory.ObjectProvider<ParcelStatusClient> parcelStatusClient) {
    this.identity = identity;
    this.assignments = assignments;
    this.proofs = proofs;
    this.parcelStatusClient = parcelStatusClient.getIfAvailable();
  }
  private IdentityCourierClient.Courier courier(Jwt jwt) {
    if (jwt == null || jwt.getSubject() == null || jwt.getSubject().isBlank() || jwt.getSubject().length() > 255)
      throw new ProofException(401, "INVALID_SUBJECT", "A valid courier session is required.");
    return identity.currentCourier(jwt.getTokenValue());
  }
  private AssignmentRepository.Assignment owned(UUID parcelId, IdentityCourierClient.Courier courier) {
    var assignment = assignments.find(parcelId)
        .orElseThrow(() -> new ProofException(404, "ASSIGNMENT_NOT_FOUND", "Delivery assignment not found."));
    if (!assignment.courierId().equals(courier.id()) || !assignment.courierUserId().equals(courier.userId()))
      throw new ProofException(403, "DELIVERY_FORBIDDEN", "This delivery is not assigned to you.");
    return assignment;
  }
  public List<ProofRepository.DeliverySummary> deliveries(Jwt jwt) {
    var courier = courier(jwt);
    var rows = proofs.deliveries(courier.id(), courier.userId());
    if (rows.isEmpty() || parcelStatusClient == null) return rows;
    var statuses = parcelStatusClient.getParcelStatuses(rows.stream().map(ProofRepository.DeliverySummary::parcelId).toList());
    if (statuses.isEmpty()) return rows;
    // Recheck in one read after enrichment, so reassigned deliveries cannot disclose contact details.
    if (statuses.values().stream().anyMatch(parcel -> parcel.hasRecipient() || parcel.hasParcel()))
      rows = proofs.deliveries(courier.id(), courier.userId());
    return rows.stream()
        .map(row -> enrich(row, statuses.get(row.parcelId()))).toList();
  }
  public List<ProofRepository.FormerAssignment> formerAssignments(Jwt jwt, int offset) {
    if (offset < 0) throw new ProofException(400, "INVALID_HISTORY_OFFSET", "The history offset must be non-negative.");
    return proofs.formerAssignments(courier(jwt).id(), offset);
  }
  public List<ProofRepository.HistoricalProofRevision> historicalProofs(Jwt jwt, int offset) {
    if (offset < 0) throw new ProofException(400, "INVALID_HISTORY_OFFSET", "The history offset must be non-negative.");
    var courier = courier(jwt);
    return proofs.historicalProofs(courier.id(), courier.userId(), jwt.getSubject(), offset);
  }
  public ProofRepository.DeliverySummary delivery(UUID parcelId, Jwt jwt) {
    var courier = courier(jwt);
    var assignment = owned(parcelId, courier);
    var proof = proofs.find(parcelId).orElse(null);
    var parcel = parcelStatusClient == null ? null : parcelStatusClient.getParcel(parcelId);
    if (parcel != null && (parcel.hasRecipient() || parcel.hasParcel())) assignment = owned(parcelId, courier);
    return enrich(new ProofRepository.DeliverySummary(parcelId, assignment.courierId(), assignment.assignedAt(),
        proof == null ? null : proof.id(), proof == null ? null : proof.completionState(),
        assignment.assignmentStatus(), assignment.respondedAt(), assignment.rejectionReason()), parcel);
  }

  private static ProofRepository.DeliverySummary enrich(ProofRepository.DeliverySummary row,
      com.zentro.contracts.parcel.v1.ParcelResponse source) {
    if (source == null) return row;
    boolean active = !"REJECTED".equals(row.assignmentStatus());
    var recipient = active && source.hasRecipient()
        ? new ProofRepository.DeliveryRecipient(source.getRecipient().getName(), source.getRecipient().getPhone(),
            source.getRecipient().getAddress(), source.getRecipient().getCity()) : null;
    var parcel = active && source.hasParcel()
        ? new ProofRepository.DeliveryParcel(source.getParcel().getWeightKg(), source.getParcel().getSize(),
            source.getParcel().getCategory()) : null;
    return new ProofRepository.DeliverySummary(row.parcelId(), row.courierId(), row.assignedAt(), row.proofId(),
        row.completionState(), row.assignmentStatus(), row.respondedAt(), row.rejectionReason(),
        source.getTrackingNumber(), source.getStatus(), recipient, parcel);
  }
  public ProofResponse proof(UUID parcelId, Jwt jwt) {
    owned(parcelId, courier(jwt));
    var proof = proofs.find(parcelId)
        .orElseThrow(() -> new ProofException(404, "PROOF_NOT_FOUND", "No proof has been recorded yet."));
    return proofs.photoResponse(proof.id(), null).orElseGet(() -> ProofResponse.from(proof));
  }
  public ProofRepository.Submission submit(UUID parcelId, Jwt jwt, SubmitProofRequest request) {
    var courier = courier(jwt);
    var assignment = owned(parcelId, courier);
    if ("REJECTED".equals(assignment.assignmentStatus()))
      throw new ProofException(409, "ASSIGNMENT_REJECTED", "Cannot submit proof for a rejected assignment.");
    if (request == null) throw new ProofException(400, "INVALID_PROOF", "Proof fields are required.");
    return proofs.saveOwned(parcelId, courier.id(), courier.userId(), jwt.getSubject(), request.normalized());
  }
  public void verifyPhotoEligibility(UUID parcelId, Jwt jwt) {
    var assignment = owned(parcelId, courier(jwt));
    if (!"ACCEPTED".equals(assignment.assignmentStatus()))
      throw new ProofException(409, "ASSIGNMENT_NOT_ACCEPTED", "Accept the delivery before submitting a photo.");
    if (parcelStatusClient == null)
      throw new ProofException(503, "PARCEL_STATUS_UNAVAILABLE", "Parcel status is unavailable.");
    if (!"OUT_FOR_DELIVERY".equals(parcelStatusClient.getParcel(parcelId).getStatus()))
      throw new ProofException(409, "PROOF_STATUS_INELIGIBLE", "The parcel must be out for delivery.");
  }

  public UUID lockPhotoAnchor(UUID parcelId, Jwt jwt, SubmitProofRequest request) {
    var courier = courier(jwt);
    return proofs.lockPhotoAnchor(parcelId, courier.id(), courier.userId(), jwt.getSubject(), request).id();
  }

  public ProofResponse photoEvidence(UUID proofId, String path) {
    return proofs.photoResponse(proofId, path).orElseThrow(() -> new IllegalStateException("Photo evidence missing"));
  }

  public void verifyOwnership(UUID parcelId, Jwt jwt) { owned(parcelId, courier(jwt)); }

  public AssignmentRepository.Assignment accept(UUID parcelId, Jwt jwt) {
    var courier = courier(jwt);
    return assignments.accept(parcelId, courier.id(), courier.userId(), jwt.getSubject());
  }

  public AssignmentRepository.Assignment reject(UUID parcelId, Jwt jwt, String reason) {
    var courier = courier(jwt);
    return assignments.reject(parcelId, courier.id(), courier.userId(), reason, jwt.getSubject());
  }

  public java.util.Map<?, ?> updateStatus(UUID parcelId, Jwt jwt, String status, String reason, String note) {
    var courier = courier(jwt);
    var assignment = owned(parcelId, courier);
    if (!"ACCEPTED".equals(assignment.assignmentStatus())) {
      throw new ProofException(409, "ASSIGNMENT_NOT_ACCEPTED",
          "Accept the delivery assignment before updating parcel status.");
    }
    if (parcelStatusClient == null) {
      throw new ProofException(503, "PARCEL_STATUS_UNAVAILABLE", "Parcel status client is not configured.");
    }
    return parcelStatusClient.updateCourierStatus(parcelId, status, reason, note, jwt.getSubject());
  }
}
