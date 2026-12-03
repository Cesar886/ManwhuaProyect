ALTER TABLE stripe_subscriptions
    ADD COLUMN IF NOT EXISTS vip_days text;
