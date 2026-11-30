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
import org.springframework.web.bind.annotation.*;
import org.springframework.web.multipart.MultipartFile;

/** Photo proof creates no delivery proof until private storage upload succeeded. */
@RestController @RequestMapping("/api/v1/courier/deliveries") @PreAuthorize("hasRole('COURIER')")
public class CourierProofPhotoController {
  private final ProofOfDeliveryService proofs; private final ProofStageRepository stages; private final ProofRevisionRepository revisions; private final SupabaseProofStorage storage;
  public CourierProofPhotoController(ProofOfDeliveryService proofs,ProofStageRepository stages,ProofRevisionRepository revisions,SupabaseProofStorage storage){this.proofs=proofs;this.stages=stages;this.revisions=revisions;this.storage=storage;}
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
    if ("FINALIZED".equals(stage.state()) && stage.proofId() != null) {
      return ResponseEntity.ok(ProofResponse.from(proofs.submit(parcelId, jwt, request).proof()));
    }
    if (!"UPLOADED".equals(stage.state()) && !"UPLOADING".equals(stage.state())) {
      throw new ProofException(409, "PROOF_UPLOAD_NOT_READY", "This upload cannot be finalized.");
    }
    if("UPLOADING".equals(stage.state())) { storage.uploadToPath(path,photo,type); stages.uploaded(stage.id()); }
    var submission=proofs.submit(parcelId,jwt,request);
    int revision=revisions.next(submission.proof().id()); revisions.save(submission.proof().id(),revision,path,type,photo,jwt.getSubject()); stages.finalize(stage.id(), submission.proof().id());
    return ResponseEntity.status(submission.created()?201:200).body(ProofResponse.from(submission.proof()));
  }
  @GetMapping("/{parcelId}/proof-photo/status")
  public java.util.Map<String, Object> status(@PathVariable UUID parcelId, @AuthenticationPrincipal Jwt jwt) {
    proofs.verifyOwnership(parcelId, jwt);
    return java.util.Map.of("parcelId", parcelId, "staged", stages.hasUploadedPhoto(parcelId, jwt.getSubject()));
  }
  private static String hash(MultipartFile file){try{return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(file.getBytes()));}catch(Exception e){throw new ProofException(400,"INVALID_PROOF_IMAGE","Check the delivery photo.");}}
}
