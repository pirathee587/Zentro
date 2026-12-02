ALTER TABLE identity.courier_profile
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by_subject VARCHAR(255);

CREATE INDEX IF NOT EXISTS courier_profile_active_not_deleted_idx
  ON identity.courier_profile (is_active)
  WHERE deleted_at IS NULL;
