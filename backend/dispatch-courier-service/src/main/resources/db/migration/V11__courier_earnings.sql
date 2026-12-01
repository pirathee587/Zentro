CREATE TABLE dispatch.courier_earning_rate (
    id UUID PRIMARY KEY,
    amount_lkr NUMERIC(12,2) NOT NULL CHECK (amount_lkr > 0),
    configured_by VARCHAR(255) NOT NULL,
    effective_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE dispatch.courier_payout (
    id UUID PRIMARY KEY,
    courier_user_id UUID NOT NULL,
    payment_reference VARCHAR(160) NOT NULL UNIQUE CHECK (length(trim(payment_reference)) > 0),
    paid_on DATE NOT NULL,
    recorded_by VARCHAR(255) NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE dispatch.courier_earning (
    parcel_id UUID PRIMARY KEY,
    review_id UUID NOT NULL UNIQUE REFERENCES dispatch.proof_review(id),
    courier_user_id UUID NOT NULL,
    courier_profile_id UUID NOT NULL,
    courier_subject VARCHAR(255) NOT NULL,
    tracking_reference VARCHAR(100) NOT NULL,
    completed_at TIMESTAMPTZ NOT NULL,
    rate_id UUID REFERENCES dispatch.courier_earning_rate(id),
    amount_lkr NUMERIC(12,2) CHECK (amount_lkr > 0),
    payout_id UUID REFERENCES dispatch.courier_payout(id),
    CHECK ((rate_id IS NULL) = (amount_lkr IS NULL)),
    CHECK (payout_id IS NULL OR rate_id IS NOT NULL)
);

CREATE INDEX ix_courier_earning_owner_date ON dispatch.courier_earning(courier_user_id, completed_at DESC);
CREATE INDEX ix_courier_earning_unpaid ON dispatch.courier_earning(completed_at DESC) WHERE payout_id IS NULL;

-- One outbox event when a delivery becomes payable, and one per confirmed manual payout.
CREATE FUNCTION dispatch.inbox_earnings_event() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE event_id uuid; kind text; aggregate_id uuid;
BEGIN
    IF NEW.amount_lkr IS NULL THEN RETURN NEW; END IF;
    IF TG_OP = 'UPDATE' AND OLD.amount_lkr IS NOT NULL THEN RETURN NEW; END IF;
    event_id := gen_random_uuid();
    kind := 'EARNING_RECORDED';
    aggregate_id := NEW.parcel_id;
    INSERT INTO dispatch.outbox_event(event_id,aggregate_id,event_type,payload,occurred_at)
    VALUES(event_id,aggregate_id,'notification.earnings',jsonb_build_object(
      'eventId',event_id,'eventType','notification.earnings','occurredAt',now(),'aggregateId',aggregate_id,
      'payload',jsonb_build_object('kind',kind,'courierSubject',NEW.courier_subject)),now());
    RETURN NEW;
END $$;
CREATE TRIGGER trg_courier_earning_inbox AFTER INSERT OR UPDATE OF amount_lkr ON dispatch.courier_earning
FOR EACH ROW EXECUTE FUNCTION dispatch.inbox_earnings_event();
