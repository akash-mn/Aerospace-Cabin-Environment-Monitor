BEGIN;
CREATE TABLE IF NOT EXISTS aerosense_samples (
  id text PRIMARY KEY,
  session_id text NOT NULL,
  received_ms bigint NOT NULL,
  sample jsonb NOT NULL CHECK (jsonb_typeof(sample)='object')
);
CREATE INDEX IF NOT EXISTS aero_session_time ON aerosense_samples(session_id, received_ms DESC, id);
CREATE INDEX IF NOT EXISTS aero_recent ON aerosense_samples(received_ms DESC);
COMMIT;
