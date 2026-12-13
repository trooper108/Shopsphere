-- MIGRATION 001: payments and idempotency keys.

CREATE TABLE payments (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id       UUID NOT NULL,          -- lives in the order service's DB: no FK possible
    user_id        TEXT NOT NULL,
    amount_cents   BIGINT NOT NULL CHECK (amount_cents >= 0),
    currency       TEXT NOT NULL DEFAULT 'INR',
    status         TEXT NOT NULL CHECK (status IN ('succeeded', 'failed')),
    -- We never store card numbers - only which (mock) method was used.
    -- Real systems keep raw card data with a PCI-DSS certified provider (Stripe,
    -- Razorpay) and only ever see a token like "tok_123".
    method         TEXT NOT NULL,
    failure_reason TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payments_user_created ON payments (user_id, created_at DESC);
CREATE INDEX idx_payments_order ON payments (order_id);

-- LAST LINE OF DEFENSE against double charging: a PARTIAL UNIQUE INDEX allows many
-- FAILED payments per order, but at most ONE SUCCEEDED payment. Even if every
-- application-level check had a bug, the database itself refuses a second charge.
CREATE UNIQUE INDEX uq_payments_one_success_per_order
    ON payments (order_id) WHERE status = 'succeeded';

-- IDEMPOTENCY KEYS: the client sends a unique "Idempotency-Key" header per payment
-- attempt. We remember the key and the response, so a retried request (double
-- click, network timeout, mobile app retry) gets the SAME answer instead of
-- charging again. This is exactly how Stripe's API works.
CREATE TABLE idempotency_keys (
    -- Scoped PER USER: another user who somehow learns your key can't read your
    -- stored response by replaying it.
    user_id      TEXT NOT NULL,
    key          TEXT NOT NULL,
    -- Hash of the request body: the same key with a DIFFERENT body is a client bug.
    request_hash TEXT NOT NULL,
    status_code  INTEGER,   -- NULL while the first request is still being processed
    response     JSONB,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, key)
);
