-- MIGRATION 001: orders, order items and status history.

CREATE TABLE orders (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- The user id comes from the AUTH service's database. Different services =
    -- different databases, so there can't be a FOREIGN KEY across them. The order
    -- service just stores the id; consistency is the services' job, not the DB's.
    user_id     TEXT NOT NULL,

    status      TEXT NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'paid', 'shipped', 'delivered', 'cancelled')),

    -- BIGINT: a big order (many items x high prices) could overflow a 32-bit INTEGER.
    total_cents BIGINT NOT NULL CHECK (total_cents >= 0),
    currency    TEXT NOT NULL DEFAULT 'INR',
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- "My orders, newest first" is our most common query: this index serves it directly.
CREATE INDEX idx_orders_user_created ON orders (user_id, created_at DESC);
CREATE INDEX idx_orders_status ON orders (status);

CREATE TABLE order_items (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    order_id         UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id       TEXT NOT NULL,

    -- SNAPSHOT of name and price AT PURCHASE TIME. If the product is renamed or its
    -- price changes next week, this order must still show what the customer paid.
    -- (Copying data on purpose is called DENORMALIZATION.)
    product_name     TEXT NOT NULL,
    unit_price_cents INTEGER NOT NULL CHECK (unit_price_cents >= 0),
    quantity         INTEGER NOT NULL CHECK (quantity > 0),

    -- GENERATED column: Postgres computes it, so it can never be inconsistent.
    line_total_cents BIGINT GENERATED ALWAYS AS (unit_price_cents::BIGINT * quantity) STORED
);

CREATE INDEX idx_order_items_order_id ON order_items (order_id);

-- AUDIT TRAIL: every status change, who made it and why. Append-only: we never
-- UPDATE or DELETE rows here. Answers "who cancelled this order and when?" -
-- valuable for support, disputes and security investigations.
CREATE TABLE order_status_history (
    id          BIGSERIAL PRIMARY KEY,
    order_id    UUID NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    from_status TEXT,            -- NULL for the very first entry (order created)
    to_status   TEXT NOT NULL,
    changed_by  TEXT NOT NULL,   -- user id, or "system" for automatic changes (Phase 6)
    reason      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_order_status_history_order_id ON order_status_history (order_id);
