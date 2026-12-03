CREATE TABLE IF NOT EXISTS stripe_payments (
    session_id text PRIMARY KEY,
    payment_intent_id text,
    user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    vip_days text NOT NULL,
    granted_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz
);

CREATE INDEX IF NOT EXISTS stripe_payments_payment_intent_id_idx
    ON stripe_payments(payment_intent_id);
