package com.zentro.dispatchcourier.earnings;

import com.zentro.dispatchcourier.exception.ProofException;
import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.UUID;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class CourierEarningsService {
  public static final ZoneId BUSINESS_ZONE = ZoneId.of("Asia/Colombo");

  public record Earning(UUID parcelId, UUID courierProfileId, String trackingReference, OffsetDateTime completedAt,
      BigDecimal amountLkr, UUID payoutId, String paymentReference, LocalDate paidOn, String recordedBy) {}
  public record Rate(UUID id, BigDecimal amountLkr, String configuredBy, OffsetDateTime effectiveAt) {}

  private final JdbcTemplate jdbc;
  public CourierEarningsService(JdbcTemplate jdbc) { this.jdbc = jdbc; }

  @Transactional
  public void recordConfirmed(UUID reviewId, String trackingReference) {
    // Older clients and isolated stubs may omit a tracking reference. Keep the delivery
    // identifiable by parcel ID without inventing a public tracking number.
    String reference = trackingReference == null ? "" : trackingReference;
    lockRateSchedule();
    jdbc.update("""
        INSERT INTO dispatch.courier_earning(parcel_id,review_id,courier_user_id,courier_profile_id,
            courier_subject,tracking_reference,completed_at,rate_id,amount_lkr)
        SELECT p.parcel_id,r.id,v.courier_user_id,v.courier_profile_id,v.submitted_by_subject,
               ?,p.completed_at,rate.id,rate.amount_lkr
        FROM dispatch.proof_review r
        JOIN dispatch.proof_revision v ON v.id=r.revision_id AND v.object_path IS NOT NULL
        JOIN dispatch.proof_of_delivery p ON p.id=v.proof_id
        LEFT JOIN LATERAL (
          SELECT id,amount_lkr FROM dispatch.courier_earning_rate
          WHERE effective_at<=p.completed_at ORDER BY effective_at DESC,id DESC LIMIT 1
        ) rate ON true
        WHERE r.id=? AND v.courier_user_id IS NOT NULL AND v.courier_profile_id IS NOT NULL AND r.decision='COMPLETED' AND p.completion_state='COMPLETED'
          AND p.id <> 'a4f5e154-0bea-4df3-b04b-7df25aecc0a1'::uuid
          AND EXISTS (SELECT 1 FROM dispatch.proof_completion_attempt x WHERE x.review_id=r.id AND x.outcome='CONFIRMED')
          AND EXISTS (SELECT 1 FROM dispatch.proof_review_audit x WHERE x.review_id=r.id AND x.to_decision='COMPLETION_PENDING')
        ON CONFLICT (parcel_id) DO NOTHING
        """, reference, reviewId);
  }

  public Rate currentRate() {
    return jdbc.query("""
        SELECT id,amount_lkr,configured_by,effective_at FROM dispatch.courier_earning_rate
        ORDER BY effective_at DESC,id DESC LIMIT 1
        """, (row,i) -> new Rate(row.getObject(1,UUID.class),row.getBigDecimal(2),
          row.getString(3),row.getObject(4,OffsetDateTime.class))).stream().findFirst().orElse(null);
  }

  @Transactional
  public Rate configure(BigDecimal amount, String actor) {
    if (amount == null || amount.signum() <= 0 || amount.stripTrailingZeros().scale() > 2
        || amount.compareTo(new BigDecimal("9999999999.99")) > 0) {
      throw new ProofException(400,"INVALID_EARNING_RATE","Enter a positive LKR rate with at most two decimal places.");
    }
    lockRateSchedule();
    UUID id = UUID.randomUUID();
    jdbc.update("INSERT INTO dispatch.courier_earning_rate (id,amount_lkr,configured_by) VALUES (?,?,?)", id, amount, actor);
    // Deliveries completed without a rate become payable at the first configured rate.
    jdbc.update("UPDATE dispatch.courier_earning SET rate_id=?,amount_lkr=? WHERE rate_id IS NULL", id, amount);
    return currentRate();
  }

  public List<Earning> list(String subject, UUID courier, LocalDate from, LocalDate to, String status, int offset) {
    if (offset < 0 || (from != null && to != null && from.isAfter(to))
        || !List.of("ALL","PAID","UNPAID","RATE_PENDING").contains(status)) {
      throw new ProofException(400,"INVALID_EARNINGS_FILTER","Check the earnings filters.");
    }
    return jdbc.query("""
        SELECT e.parcel_id,e.courier_profile_id,e.tracking_reference,e.completed_at,e.amount_lkr,
               e.payout_id,p.payment_reference,p.paid_on,p.recorded_by
        FROM dispatch.courier_earning e LEFT JOIN dispatch.courier_payout p ON p.id=e.payout_id
        WHERE (CAST(? AS varchar) IS NULL OR e.courier_subject=?)
          AND (CAST(? AS uuid) IS NULL OR e.courier_profile_id=?)
          AND (CAST(? AS timestamptz) IS NULL OR e.completed_at>=?)
          AND (CAST(? AS timestamptz) IS NULL OR e.completed_at<?)
          AND CASE ? WHEN 'PAID' THEN e.payout_id IS NOT NULL
                     WHEN 'UNPAID' THEN e.payout_id IS NULL AND e.rate_id IS NOT NULL
                     WHEN 'RATE_PENDING' THEN e.rate_id IS NULL ELSE true END
        ORDER BY e.completed_at DESC,e.parcel_id LIMIT 100 OFFSET ?
        """, (row,i) -> new Earning(row.getObject(1,UUID.class),row.getObject(2,UUID.class),row.getString(3),
          row.getObject(4,OffsetDateTime.class),row.getBigDecimal(5),row.getObject(6,UUID.class),row.getString(7),
          row.getObject(8,LocalDate.class), subject == null ? row.getString(9) : null),
        subject,subject,courier,courier,atStart(from),atStart(from),atStart(to == null ? null : to.plusDays(1)),
        atStart(to == null ? null : to.plusDays(1)),status,offset);
  }

  public record Totals(BigDecimal today, BigDecimal month, BigDecimal total, BigDecimal unpaid,
      BigDecimal paid, long awaitingRate) {}
  public record Day(LocalDate date, BigDecimal amountLkr) {}

  public Totals totals(String subject, UUID courier) {
    LocalDate today = LocalDate.now(BUSINESS_ZONE);
    return jdbc.queryForObject("""
        SELECT coalesce(sum(amount_lkr) FILTER (WHERE completed_at>=?),0),
               coalesce(sum(amount_lkr) FILTER (WHERE completed_at>=?),0),
               coalesce(sum(amount_lkr),0),
               coalesce(sum(amount_lkr) FILTER (WHERE payout_id IS NULL),0),
               coalesce(sum(amount_lkr) FILTER (WHERE payout_id IS NOT NULL),0),
               count(*) FILTER (WHERE amount_lkr IS NULL)
        FROM dispatch.courier_earning
        WHERE (CAST(? AS varchar) IS NULL OR courier_subject=?)
          AND (CAST(? AS uuid) IS NULL OR courier_profile_id=?)
        """, (row,i) -> new Totals(row.getBigDecimal(1),row.getBigDecimal(2),row.getBigDecimal(3),
          row.getBigDecimal(4),row.getBigDecimal(5),row.getLong(6)),
        atStart(today),atStart(today.withDayOfMonth(1)),subject,subject,courier,courier);
  }

  public List<Day> trend(String subject) {
    return jdbc.query("""
        SELECT (completed_at AT TIME ZONE 'Asia/Colombo')::date AS day,sum(amount_lkr)
        FROM dispatch.courier_earning
        WHERE courier_subject=? AND amount_lkr IS NOT NULL AND completed_at>=?
        GROUP BY day ORDER BY day
        """, (row,i) -> new Day(row.getObject(1,LocalDate.class),row.getBigDecimal(2)),
        subject,atStart(LocalDate.now(BUSINESS_ZONE).minusDays(29)));
  }

  public record Payout(UUID id,UUID courierProfileId,String paymentReference,LocalDate paidOn,
      BigDecimal amountLkr,int deliveryCount,String recordedBy) {}

  public List<Payout> payouts(String subject,UUID courier,int offset) {
    if (offset < 0) throw new ProofException(400,"INVALID_EARNINGS_FILTER","Check the payout page.");
    return jdbc.query("""
        SELECT p.id,e.courier_profile_id,p.payment_reference,p.paid_on,sum(e.amount_lkr),count(*),p.recorded_by
        FROM dispatch.courier_payout p JOIN dispatch.courier_earning e ON e.payout_id=p.id
        WHERE (CAST(? AS varchar) IS NULL OR e.courier_subject=?)
          AND (CAST(? AS uuid) IS NULL OR e.courier_profile_id=?)
        GROUP BY p.id,e.courier_profile_id
        ORDER BY p.paid_on DESC,p.recorded_at DESC,p.id LIMIT 100 OFFSET ?
        """,(row,i) -> new Payout(row.getObject(1,UUID.class),row.getObject(2,UUID.class),row.getString(3),
          row.getObject(4,LocalDate.class),row.getBigDecimal(5),row.getInt(6),subject == null ? row.getString(7) : null),
        subject,subject,courier,courier,offset);
  }

  private static OffsetDateTime atStart(LocalDate date) {
    return date == null ? null : date.atStartOfDay(BUSINESS_ZONE).toOffsetDateTime();
  }

  @Transactional
  public UUID recordPayout(UUID courierProfileId, List<UUID> parcelIds, String reference, LocalDate paidOn, String actor) {
    String cleanReference = reference == null ? "" : reference.strip();
    if (courierProfileId == null || parcelIds == null || parcelIds.isEmpty() || parcelIds.size() > 100
        || parcelIds.stream().anyMatch(java.util.Objects::isNull) || parcelIds.stream().distinct().count() != parcelIds.size()
        || cleanReference.isEmpty() || cleanReference.length() > 160 || paidOn == null
        || paidOn.isAfter(LocalDate.now(BUSINESS_ZONE))) {
      throw new ProofException(400,"INVALID_PAYOUT","Select eligible earnings and enter the confirmed payment date and reference.");
    }
    UUID payout = UUID.randomUUID();
    var parcels = parcelIds.stream().sorted().toList();
    UUID user = null;
    for (UUID parcel : parcels) {
      var owners = jdbc.query("""
          SELECT courier_user_id FROM dispatch.courier_earning
          WHERE parcel_id=? AND courier_profile_id=? AND payout_id IS NULL AND rate_id IS NOT NULL
            AND (completed_at AT TIME ZONE 'Asia/Colombo')::date <= ?
          FOR UPDATE
          """, (row,i) -> row.getObject(1,UUID.class), parcel, courierProfileId, paidOn);
      if (owners.isEmpty() || (user != null && !user.equals(owners.getFirst())))
        throw new ProofException(409,"PAYOUT_CONFLICT","An earning is unavailable for this payout.");
      user = owners.getFirst();
    }
    if (jdbc.update("""
        INSERT INTO dispatch.courier_payout(id,courier_user_id,payment_reference,paid_on,recorded_by)
        VALUES (?,?,?,?,?) ON CONFLICT (payment_reference) DO NOTHING
        """, payout,user,cleanReference,paidOn,actor) != 1) {
      throw new ProofException(409,"PAYOUT_REFERENCE_USED","This payment reference was already recorded.");
    }
    for (UUID parcel : parcels) jdbc.update("UPDATE dispatch.courier_earning SET payout_id=? WHERE parcel_id=?",payout,parcel);
    jdbc.update("""
        INSERT INTO dispatch.outbox_event(event_id,aggregate_id,event_type,payload,occurred_at)
        SELECT ?,?,'notification.earnings',jsonb_build_object(
          'eventId',CAST(? AS uuid),'eventType','notification.earnings','occurredAt',now(),'aggregateId',CAST(? AS uuid),
          'payload',jsonb_build_object('kind','PAYOUT_RECORDED','courierSubject',courier_subject)),now()
        FROM dispatch.courier_earning WHERE parcel_id=?
        """,payout,payout,payout,payout,parcels.getFirst());
    return payout;
  }

  /** Hold this transaction lock before taking the authoritative completion timestamp. */
  public void lockRateSchedule() {
    jdbc.query("SELECT pg_advisory_xact_lock(794856224)", (org.springframework.jdbc.core.RowCallbackHandler) row -> {});
  }
}
