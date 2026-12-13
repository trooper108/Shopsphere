-- MIGRATION 002: refresh tokens
--
-- Access tokens (JWTs) are STATELESS: we can't revoke them, so they expire quickly.
-- Refresh tokens are STATEFUL: each one is a row here, so we CAN revoke them
-- (logout, password change, theft detected).

CREATE TABLE refresh_tokens (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- FOREIGN KEY: every token belongs to a real user. ON DELETE CASCADE means
    -- deleting a user automatically deletes their tokens too.
    user_id     UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

    -- We store a SHA-256 HASH of the token, never the token itself.
    -- If the database leaks, the attacker gets hashes that are useless as tokens.
    token_hash  TEXT NOT NULL UNIQUE,

    -- All tokens created from one login share a "family". Each refresh replaces
    -- the old token with a new one in the same family (ROTATION). If an already-used
    -- token is presented again, someone copied it -> we revoke the whole family.
    family_id   UUID NOT NULL,

    expires_at  TIMESTAMPTZ NOT NULL,
    revoked_at  TIMESTAMPTZ,          -- NULL = still valid
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Indexes make these lookups fast instead of scanning the whole table.
CREATE INDEX idx_refresh_tokens_user_id   ON refresh_tokens (user_id);
CREATE INDEX idx_refresh_tokens_family_id ON refresh_tokens (family_id);
