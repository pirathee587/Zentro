-- Keep historical review evidence immutable and store corrected details per revision.
ALTER TABLE dispatch.proof_revision
    ADD COLUMN recipient_name VARCHAR(100),
    ADD COLUMN notes VARCHAR(500),
    ADD COLUMN proof_reference VARCHAR(200),
    ADD COLUMN courier_user_id UUID,
    ADD COLUMN courier_profile_id UUID;
