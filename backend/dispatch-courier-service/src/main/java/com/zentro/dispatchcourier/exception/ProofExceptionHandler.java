package com.zentro.dispatchcourier.exception;

import com.zentro.dispatchcourier.courier.controller.CourierDeliveryController;
import com.zentro.dispatchcourier.earnings.CourierEarningsController;
import com.zentro.dispatchcourier.pod.CourierProofPhotoController;
import com.zentro.dispatchcourier.pod.DispatcherProofReviewController;
import com.zentro.dispatchcourier.pod.ProofCompletionController;
import org.springframework.dao.DataAccessException;
import org.springframework.http.ProblemDetail;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.transaction.TransactionException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.method.annotation.MethodArgumentTypeMismatchException;
import org.springframework.web.server.ResponseStatusException;

@RestControllerAdvice(assignableTypes = {CourierDeliveryController.class, CourierProofPhotoController.class,
    DispatcherProofReviewController.class, ProofCompletionController.class, CourierEarningsController.class})
public class ProofExceptionHandler {
  @ExceptionHandler(ProofException.class)
  public ResponseEntity<ProblemDetail> proof(ProofException error) {
    var body = ProblemDetail.forStatusAndDetail(org.springframework.http.HttpStatusCode.valueOf(error.status()), error.getMessage());
    body.setProperty("code", error.code());
    if (!error.fieldErrors().isEmpty()) body.setProperty("fieldErrors", error.fieldErrors());
    return ResponseEntity.status(error.status()).header("Cache-Control", "no-store").body(body);
  }
  @ExceptionHandler({HttpMessageNotReadableException.class, MethodArgumentTypeMismatchException.class})
  public ResponseEntity<ProblemDetail> invalid(Exception ignored) {
    return proof(new ProofException(400, "INVALID_REQUEST", "Check the request fields."));
  }
  @ExceptionHandler({DataAccessException.class, TransactionException.class})
  public ResponseEntity<ProblemDetail> storage(Exception ignored) {
    return proof(new ProofException(503, "PROOF_STORAGE_UNAVAILABLE", "Delivery data is unavailable. Refresh before retrying."));
  }
  @ExceptionHandler(ResponseStatusException.class)
  public ResponseEntity<ProblemDetail> identity(ResponseStatusException error) {
    int status = error.getStatusCode().value();
    return proof(new ProofException(status, "COURIER_VERIFICATION_FAILED",
        status == 503 ? "Courier identity is unavailable. Try again later." : "Courier access could not be verified."));
  }
}
