-- Runs automatically ONCE, when the Postgres container starts with an empty volume.
--
-- "Database per service" pattern: each microservice owns its data.
-- The auth service may NOT read the orders tables directly and vice versa;
-- they must talk through APIs or events. This keeps services independent:
-- you can change one service's schema without breaking the other.
--
-- Locally both databases live on one Postgres server to save RAM.
-- In production they could be on completely separate servers.

CREATE DATABASE auth_db;
CREATE DATABASE order_db;
CREATE DATABASE payment_db;
