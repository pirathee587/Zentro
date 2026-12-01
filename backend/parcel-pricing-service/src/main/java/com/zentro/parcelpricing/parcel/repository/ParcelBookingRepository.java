package com.zentro.parcelpricing.parcel.repository;

import com.zentro.parcelpricing.parcel.entity.DestinationType;
import com.zentro.parcelpricing.parcel.entity.ParcelBooking;
import com.zentro.parcelpricing.parcel.entity.ParcelSize;
import com.zentro.parcelpricing.parcel.entity.ParcelStatus;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.time.OffsetDateTime;
import java.util.List;
import java.util.Optional;
import java.util.UUID;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Repository;
import org.springframework.transaction.annotation.Transactional;

/** JdbcTemplate access to parcel.parcel, the booking table owned by this service. */
@Repository
public class ParcelBookingRepository {
  static final String TRACKING_REF_CONSTRAINT = "uq_parcel_tracking_ref";
  static final String IDEMPOTENCY_CONSTRAINT = "uq_parcel_customer_idempotency";

  private static final String COLUMNS = """
      id, tracking_ref, customer_subject,
      sender_name, sender_phone, sender_address, sender_city,
      recipient_name, recipient_phone, recipient_address, recipient_city,
      weight_kg, size, category, description, destination_type, is_express, notes,
      fee, currency, estimated_days, status, idempotency_key, request_hash, fingerprint_version, created_at, updated_at
      """;

  private static final RowMapper<ParcelBooking> ROW_MAPPER = ParcelBookingRepository::mapRow;

  private final JdbcTemplate jdbc;

  public ParcelBookingRepository(JdbcTemplate jdbc) {
    this.jdbc = jdbc;
  }

  /**
   * Inserts a new booking in its own transaction and returns the stored row.
   *
   * @throws DuplicateKeyException when the tracking reference or the (customer, idempotency key) pair already exists
   */
  @Transactional
  public ParcelBooking insert(ParcelBooking booking) {
    return jdbc.queryForObject("""
        INSERT INTO parcel.parcel (
            tracking_ref, customer_subject,
            sender_name, sender_phone, sender_address, sender_city,
            recipient_name, recipient_phone, recipient_address, recipient_city,
            weight_kg, size, category, description, destination_type, is_express, notes,
            fee, currency, estimated_days, status, idempotency_key, request_hash, fingerprint_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        RETURNING """ + " " + COLUMNS,
        ROW_MAPPER,
        booking.trackingRef(),
        booking.customerSubject(),
        booking.sender().name(),
        booking.sender().phone(),
        booking.sender().address(),
        booking.sender().city(),
        booking.recipient().name(),
        booking.recipient().phone(),
        booking.recipient().address(),
        booking.recipient().city(),
        booking.weightKg(),
        booking.size() == null ? null : booking.size().name(),
        booking.category(),
        booking.description(),
        booking.destinationType() == null ? null : booking.destinationType().name(),
        booking.express(),
        booking.notes(),
        booking.fee(),
        booking.currency(),
        booking.estimatedDays(),
        booking.status().name(),
        booking.idempotencyKey(),
        booking.requestHash(), booking.fingerprintVersion());
  }

  public Optional<ParcelBooking> findByCustomerAndIdempotencyKey(String customerSubject, String idempotencyKey) {
    List<ParcelBooking> rows = jdbc.query(
        "SELECT " + COLUMNS + " FROM parcel.parcel WHERE customer_subject = ? AND idempotency_key = ?",
        ROW_MAPPER, customerSubject, idempotencyKey);
    return rows.stream().findFirst();
  }

  /**
   * Returns a customer booking by its UUID, scoped to the owner. Returns empty when the parcel does not exist
   * or belongs to a different customer. The same 404 response is returned in both cases to prevent enumeration.
   * Merchant-owned rows (merchant_id IS NOT NULL) are excluded: they are not customer bookings.
   */
  public Optional<ParcelBooking> findByIdAndOwner(UUID id, String customerSubject) {
    List<ParcelBooking> rows = jdbc.query(
        "SELECT " + COLUMNS + " FROM parcel.parcel WHERE id = ? AND customer_subject = ? AND merchant_id IS NULL",
        ROW_MAPPER, id, customerSubject);
    return rows.stream().findFirst();
  }

  /**
   * Returns any parcel by its UUID regardless of owner. Used by DISPATCHER and SERVICE actors who have
   * been authorized before this call. Never exposes ownership-scoped filtering to privileged callers.
   */
  public Optional<ParcelBooking> findById(UUID id) {
    List<ParcelBooking> rows = jdbc.query(
        "SELECT " + COLUMNS + " FROM parcel.parcel WHERE id = ?",
        ROW_MAPPER, id);
    return rows.stream().findFirst();
  }

  public record ParcelStatusRow(UUID id, String trackingRef, String status) {}

  public List<ParcelBooking> findByIds(List<UUID> ids) {
    if (ids.isEmpty()) return List.of();
    return org.springframework.jdbc.core.simple.JdbcClient.create(jdbc)
        .sql("SELECT " + COLUMNS + " FROM parcel.parcel WHERE id IN (:ids)")
        .param("ids", ids).query(ROW_MAPPER).list();
  }

  public List<ParcelStatusRow> findStatuses(List<UUID> ids) {
    if (ids.isEmpty()) return List.of();
    return org.springframework.jdbc.core.simple.JdbcClient.create(jdbc).sql("""
        SELECT id, tracking_ref, status FROM parcel.parcel WHERE id IN (:ids)
        """).param("ids", ids).query((row, number) ->
        new ParcelStatusRow(row.getObject("id", UUID.class), row.getString("tracking_ref"), row.getString("status"))).list();
  }

  public List<ParcelBooking> findCustomerPage(String subject, List<String> statuses, String search, int offset, int size) {
    var args = new java.util.ArrayList<Object>();
    String where = customerWhere(subject, statuses, search, args);
    args.add(size); args.add(offset);
    return jdbc.query("SELECT " + COLUMNS + " FROM parcel.parcel WHERE " + where + " ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
        ROW_MAPPER, args.toArray());
  }

  public long countCustomer(String subject, List<String> statuses, String search) {
    var args = new java.util.ArrayList<Object>();
    String where = customerWhere(subject, statuses, search, args);
    return jdbc.queryForObject("SELECT count(*) FROM parcel.parcel WHERE " + where, Long.class, args.toArray());
  }

  public List<java.util.Map<String,Object>> customerStatusCounts(String subject) {
    return jdbc.queryForList("SELECT status, count(*) AS total FROM parcel.parcel WHERE customer_subject=? AND merchant_id IS NULL GROUP BY status", subject);
  }

  public List<java.util.Map<String,Object>> customerFees(String subject, java.time.Instant start, java.time.Instant end) {
    return jdbc.queryForList("SELECT currency, sum(fee) AS total, sum(CASE WHEN created_at>=? AND created_at<? THEN fee ELSE 0 END) AS monthly "
        + "FROM parcel.parcel WHERE customer_subject=? AND merchant_id IS NULL GROUP BY currency ORDER BY currency",
        java.sql.Timestamp.from(start), java.sql.Timestamp.from(end), subject);
  }

  public List<java.util.Map<String,Object>> customerTotalFees(String subject) {
    return jdbc.queryForList("SELECT currency, sum(fee) AS total FROM parcel.parcel "
        + "WHERE customer_subject=? AND merchant_id IS NULL GROUP BY currency ORDER BY currency", subject);
  }

  public Optional<ParcelBooking> findPublicReference(String reference) {
    return jdbc.query("SELECT " + COLUMNS + " FROM parcel.parcel WHERE tracking_ref=?", ROW_MAPPER,
        reference.toUpperCase(java.util.Locale.ROOT)).stream().findFirst();
  }

  public Optional<ParcelBooking> findCustomerReference(String subject, String reference) {
    return jdbc.query("SELECT " + COLUMNS + " FROM parcel.parcel WHERE customer_subject=? AND merchant_id IS NULL "
        + "AND (id::text=? OR tracking_ref=?)", ROW_MAPPER, subject, reference, reference.toUpperCase(java.util.Locale.ROOT)).stream().findFirst();
  }

  private String customerWhere(String subject, List<String> statuses, String search, List<Object> args) {
    String where = "customer_subject=? AND merchant_id IS NULL"; args.add(subject);
    if (!statuses.isEmpty()) {
      where += " AND status IN (" + String.join(",", java.util.Collections.nCopies(statuses.size(), "?")) + ")";
      args.addAll(statuses);
    }
    if (search != null && !search.isBlank()) {
      where += " AND (tracking_ref ILIKE ? OR recipient_city ILIKE ? OR recipient_name ILIKE ?)";
      String pattern = "%" + search.trim() + "%"; args.add(pattern); args.add(pattern); args.add(pattern);
    }
    return where;
  }

  /** True when the duplicate key came from the tracking reference constraint (a random collision). */
  public static boolean isTrackingRefCollision(DuplicateKeyException ex) {
    return violates(ex, TRACKING_REF_CONSTRAINT);
  }

  /** True when the duplicate key came from the per-customer idempotency key constraint. */
  public static boolean isIdempotencyKeyDuplicate(DuplicateKeyException ex) {
    return violates(ex, IDEMPOTENCY_CONSTRAINT);
  }

  private static boolean violates(Throwable ex, String constraint) {
    for (Throwable t = ex; t != null; t = t.getCause()) {
      if (t.getMessage() != null && t.getMessage().contains(constraint)) {
        return true;
      }
      if (t.getCause() == t) {
        break;
      }
    }
    return false;
  }

  private static ParcelBooking mapRow(ResultSet rs, int rowNum) throws SQLException {
    String size = rs.getString("size");
    String destinationType = rs.getString("destination_type");
    return new ParcelBooking(
        rs.getObject("id", UUID.class),
        rs.getString("tracking_ref"),
        rs.getString("customer_subject"),
        new ParcelBooking.Contact(
            rs.getString("sender_name"),
            rs.getString("sender_phone"),
            rs.getString("sender_address"),
            rs.getString("sender_city")),
        new ParcelBooking.Contact(
            rs.getString("recipient_name"),
            rs.getString("recipient_phone"),
            rs.getString("recipient_address"),
            rs.getString("recipient_city")),
        rs.getBigDecimal("weight_kg"),
        size == null ? null : ParcelSize.valueOf(size),
        rs.getString("category"),
        rs.getString("description"),
        destinationType == null ? null : DestinationType.valueOf(destinationType),
        rs.getBoolean("is_express"),
        rs.getString("notes"),
        rs.getBigDecimal("fee"),
        rs.getString("currency"),
        rs.getInt("estimated_days"),
        ParcelStatus.valueOf(rs.getString("status")),
        rs.getString("idempotency_key"),
        rs.getString("request_hash"),
        rs.getInt("fingerprint_version"),
        rs.getObject("created_at", OffsetDateTime.class),
        rs.getObject("updated_at", OffsetDateTime.class));
  }
}
