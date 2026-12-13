-- MIGRATION 002: transactional OUTBOX (events to publish) and INBOX (events consumed).
-- See packages/shared/src/outbox.ts for why these exist.

CREATE TABLE outbox (
    id           UUID PRIMARY KEY,        -- = the event id
    type         TEXT NOT NULL,           -- e.g. "order.created"
    payload      JSONB NOT NULL,          -- the full event envelope
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    published_at TIMESTAMPTZ              -- NULL = not yet sent to RabbitMQ
);

-- PARTIAL index: only unpublished rows are indexed, so the relay's lookup stays
-- fast no matter how many old, already-published rows pile up.
CREATE INDEX idx_outbox_unpublished ON outbox (created_at) WHERE published_at IS NULL;

CREATE TABLE processed_events (
    consumer     TEXT NOT NULL,           -- which handler processed it
    event_id     UUID NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    -- The PRIMARY KEY makes a second insert of the same (consumer, event) fail:
    -- that's how duplicates are detected.
    PRIMARY KEY (consumer, event_id)
);
