-- MIGRATION 001: users table
--
-- A "migration" is a versioned, append-only change to the database schema.
-- Never edit a migration that already ran somewhere - add a new one instead.
-- That way every environment (laptop, CI, Neon) ends up with the SAME schema.

CREATE TABLE users (
    -- UUIDs instead of 1, 2, 3...: ids can't be guessed or enumerated
    -- (/users/1, /users/2...), and can be generated without asking the DB.
    -- gen_random_uuid() is built into Postgres 13+.
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),

    -- UNIQUE creates an index and guarantees no two accounts share an email,
    -- even if two registrations race each other. The app lowercases emails first.
    email         TEXT NOT NULL UNIQUE,

    -- We NEVER store the password itself - only its bcrypt hash.
    password_hash TEXT NOT NULL,

    name          TEXT NOT NULL,

    -- CHECK constraint: the database itself refuses any role except these two.
    role          TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),

    -- TIMESTAMPTZ stores an exact moment in time (UTC), not a local clock reading.
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
