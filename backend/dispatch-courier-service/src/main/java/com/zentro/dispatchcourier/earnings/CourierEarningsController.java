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
  public record PayoutRequest(UUID courierProfileId, List<UUID> parcelIds, String paymentReference, LocalDate paidOn, Boolean confirmed) {}
  public record RateResponse(CourierEarningsService.Rate rate) {}

  @GetMapping("/api/v1/courier/earnings")
  @PreAuthorize("hasRole('COURIER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Earning> own(@AuthenticationPrincipal Jwt jwt,
      @RequestParam(name="from", required=false) LocalDate from, @RequestParam(name="to", required=false) LocalDate to,
      @RequestParam(name="status", defaultValue="ALL") String status, @RequestParam(name="offset", defaultValue="0") int offset) {
    return earnings.list(jwt.getSubject(),null,from,to,status,offset);
  }

  @GetMapping("/api/v1/dispatch/earnings")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Earning> report(@RequestParam(name="courier", required=false) UUID courier,
      @RequestParam(name="from", required=false) LocalDate from, @RequestParam(name="to", required=false) LocalDate to,
      @RequestParam(name="status", defaultValue="ALL") String status, @RequestParam(name="offset", defaultValue="0") int offset) {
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
  public CourierEarningsService.Totals dispatchSummary(@RequestParam(name="courier", required=false) UUID courier) {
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

  @GetMapping("/api/v1/courier/earnings/payouts")
  @PreAuthorize("hasRole('COURIER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Payout> ownPayouts(@AuthenticationPrincipal Jwt jwt,
      @RequestParam(name="offset",defaultValue="0") int offset) {
    return earnings.payouts(jwt.getSubject(),null,offset);
  }

  @GetMapping("/api/v1/dispatch/earnings/payouts")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public List<CourierEarningsService.Payout> dispatchPayouts(@RequestParam(name="courier",required=false) UUID courier,
      @RequestParam(name="offset",defaultValue="0") int offset) {
    return earnings.payouts(null,courier,offset);
  }

  @PostMapping("/api/v1/dispatch/earnings/payouts")
  @PreAuthorize("hasRole('DISPATCHER') and !hasRole('SERVICE')")
  public Map<String,UUID> payout(@RequestBody PayoutRequest request,@AuthenticationPrincipal Jwt actor) {
    if (!Boolean.TRUE.equals(request.confirmed()))
      throw new ProofException(400,"PAYOUT_CONFIRMATION_REQUIRED","Confirm the manual payment before recording it.");
    return Map.of("payoutId",earnings.recordPayout(request.courierProfileId(),request.parcelIds(),
        request.paymentReference(),request.paidOn(),actor.getSubject()));
  }
}
