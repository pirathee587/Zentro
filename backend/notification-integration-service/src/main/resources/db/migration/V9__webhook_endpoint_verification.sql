ALTER TABLE notification.webhook_subscription
    ADD COLUMN verification_status VARCHAR(16) NOT NULL DEFAULT 'UNVERIFIED'
        CHECK (verification_status IN ('UNVERIFIED','VERIFIED','FAILED')),
    ADD COLUMN verification_attempted_at TIMESTAMPTZ,
    ADD COLUMN verification_http_status INTEGER;

ALTER TABLE notification.webhook_delivery_replay
    ADD COLUMN actor_role VARCHAR(12) NOT NULL DEFAULT 'DISPATCHER'
        CHECK (actor_role IN ('DISPATCHER','MERCHANT'));
