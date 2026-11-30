package com.zentro.dispatchcourier.pod;

import com.zentro.dispatchcourier.courier.dto.ProofResponse;
import com.zentro.dispatchcourier.courier.dto.SubmitProofRequest;
import com.zentro.dispatchcourier.courier.service.ProofOfDeliveryService;
import com.zentro.dispatchcourier.exception.ProofException;
import java.security.MessageDigest;
import java.util.HexFormat;
import java.util.UUID;
import org.springframework.http.ResponseEntity;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** Photo proof creates no delivery proof until private storage upload succeeded. */
@RestController @RequestMapping("/api/v1/courier/deliveries") @PreAuthorize("hasRole('COURIER')")
public class CourierProofPhotoController {
  private final ProofOfDeliveryService proofs; private final ProofStageRepository stages; private final ProofRevisionRepository revisions; private final SupabaseProofStorage storage;
  private final TransactionTemplate transactions;
  public CourierProofPhotoController(ProofOfDeliveryService proofs,ProofStageRepository stages,ProofRevisionRepository revisions,SupabaseProofStorage storage, TransactionTemplate transactions){this.proofs=proofs;this.stages=stages;this.revisions=revisions;this.storage=storage;this.transactions=transactions;}
  @PostMapping(value="/{parcelId}/proof-photo",consumes="multipart/form-data")
  public ResponseEntity<ProofResponse> submit(@PathVariable UUID parcelId,@RequestHeader("Idempotency-Key") UUID key,@AuthenticationPrincipal Jwt jwt,
      @RequestPart String recipientName,@RequestPart(required=false) String notes,@RequestPart String proofReference,@RequestPart MultipartFile photo){
    proofs.verifyOwnership(parcelId, jwt);
    var request = new SubmitProofRequest(recipientName, notes, proofReference).normalized();
    String type = ProofImageValidator.validate(photo);
    String hash = hash(photo);
    String path = "proofs/staged/" + parcelId + "/" + key;
    var stage=stages.begin(parcelId,jwt.getSubject(),key,path,type,photo.getSize(),hash);
    if (!hash.equals(stage.sha256()) || !type.equals(stage.type()) || photo.getSize() != stage.size()) {
      throw new ProofException(409, "PROOF_UPLOAD_CONFLICT", "This upload key was used with a different photo.");
    }
    if (!"FINALIZED".equals(stage.state())) {
      proofs.verifyPhotoEligibility(parcelId, jwt);
    }
    if ("UPLOADING".equals(stage.state())) {
      storage.uploadToPath(path, photo, type);
      stages.uploaded(stage.id());
    }

    return transactions.execute(transaction -> {
      stages.lock(stage.id());
      var persisted = stages.byKey(parcelId, jwt.getSubject(), key).orElseThrow();
      if ("FINALIZED".equals(persisted.state())) {
        var evidence = proofs.photoEvidence(persisted.proofId(), path);
        if (!request.equals(new SubmitProofRequest(evidence.recipientName(), evidence.notes(), evidence.proofReference())))
          throw new ProofException(409, "PROOF_UPLOAD_CONFLICT", "This upload key was used with different proof details.");
        return ResponseEntity.ok(evidence);
      }
      if (!"UPLOADED".equals(persisted.state()))
        throw new ProofException(409, "PROOF_UPLOAD_NOT_READY", "This upload cannot be finalized.");
      UUID proofId = proofs.lockPhotoAnchor(parcelId, jwt, request);
      revisions.save(proofId, revisions.next(proofId), path, type, photo, jwt.getSubject(), request);
      if (!stages.finalize(stage.id(), proofId)) throw new IllegalStateException("Photo stage changed");
      return ResponseEntity.status(201).body(proofs.photoEvidence(proofId, path));
    });
  }
  @GetMapping("/{parcelId}/proof-photo/status")
  public java.util.Map<String, Object> status(@PathVariable UUID parcelId, @AuthenticationPrincipal Jwt jwt) {
    proofs.verifyOwnership(parcelId, jwt);
    return java.util.Map.of("parcelId", parcelId, "staged", stages.hasUploadedPhoto(parcelId, jwt.getSubject()));
  }
  private static String hash(MultipartFile file){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file.getBytes()));}catch(Exception e){throw new ProofException(400,"INVALID_PROOF_IMAGE","Check the delivery photo.");}}
}
