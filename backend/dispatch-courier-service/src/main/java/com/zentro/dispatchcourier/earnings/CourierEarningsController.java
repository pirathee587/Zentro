package com.zentro.dispatchcourier.earnings;

import com.zentro.dispatchcourier.exception.ProofException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.security.oauth2.jwt.Jwt;
import org.springframework.web.bind.annotation.*;

@RestController
public class CourierEarningsController {
  private final CourierEarningsService earnings;
  public CourierEarningsController(CourierEarningsService earnings) { this.earnings = earnings; }
  public record RateRequest(BigDecimal amountLkr) {}
  public record PayoutRequest(UUID courierProfileId, List<UUID> parcelIds, String paymentReference, LocalDate paidOn, boolean confirmed) {}
  public record RateResponse(CourierEarningsService.Rate rate) {}

  @GetMapping("/api/v1/courier/earnings")
  @PreAuthorize("hasRole('COURIER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Earning> own(@AuthenticationPrincipal Jwt jwt,
      @RequestParam(required=false) LocalDate from, @RequestParam(required=false) LocalDate to,
      @RequestParam(defaultValue="ALL") String status, @RequestParam(defaultValue="0") int offset) {
    return earnings.list(jwt.getSubject(),null,from,to,status,offset);
  }

  @GetMapping("/api/v1/dispatch/earnings")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Earning> report(@RequestParam(required=false) UUID courier,
      @RequestParam(required=false) LocalDate from, @RequestParam(required=false) LocalDate to,
      @RequestParam(defaultValue="ALL") String status, @RequestParam(defaultValue="0") int offset) {
    return earnings.list(null,courier,from,to,status,offset);
  }

  public record Summary(CourierEarningsService.Totals totals, List<CourierEarningsService.Day> trend) {}

  @GetMapping("/api/v1/courier/earnings/summary")
  @PreAuthorize("hasRole('COURIER') and !hasRole('SERVICE')")
  public Summary ownSummary(@AuthenticationPrincipal Jwt jwt) {
    return new Summary(earnings.totals(jwt.getSubject(),null),earnings.trend(jwt.getSubject()));
  }

  @GetMapping("/api/v1/dispatch/earnings/summary")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public CourierEarningsService.Totals dispatchSummary(@RequestParam(required=false) UUID courier) {
    return earnings.totals(null,courier);
  }

  @GetMapping("/api/v1/dispatch/earnings/rate")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public RateResponse rate() { return new RateResponse(earnings.currentRate()); }

  @PostMapping("/api/v1/dispatch/earnings/rate")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public RateResponse configure(@RequestBody RateRequest request, @AuthenticationPrincipal Jwt actor) {
    return new RateResponse(earnings.configure(request.amountLkr(),actor.getSubject()));
  }

  @PostMapping("/api/v1/dispatch/earnings/payouts")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public Map<String,UUID> payout(@RequestBody PayoutRequest request,@AuthenticationPrincipal Jwt actor) {
    if (!request.confirmed())
      throw new ProofException(400,"PAYOUT_CONFIRMATION_REQUIRED","Confirm the manual payment before recording it.");
    return Map.of("payoutId",earnings.recordPayout(request.courierProfileId(),request.parcelIds(),
        request.paymentReference(),request.paidOn(),actor.getSubject()));
  }
}
