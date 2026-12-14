# Deploying ShopSphere for free

This guide puts the whole system online at **zero cost, with no credit card**. Follow the steps in
order. The whole setup takes about an hour the first time.

| Piece                | Provider          | Free plan used          |
| -------------------- | ----------------- | ----------------------- |
| Frontend (React)     | **Vercel**        | Hobby                   |
| Backend (7 services) | **Render**        | Free web service        |
| PostgreSQL ×3        | **Neon**          | Free (1 project, 3 DBs) |
| MongoDB              | **MongoDB Atlas** | M0 (free cluster)       |
| Redis                | **Upstash**       | Free (500K commands/mo) |
| RabbitMQ             | **CloudAMQP**     | Little Lemur (free)     |

```text
 Browser ──HTTPS──▶ Vercel (static React app)
    │
    └──HTTPS /api──▶ Render: ONE container
                     ┌─────────────────────────────────────────────┐
                     │ gateway :$PORT  (the only public port)      │
                     │   └▶ auth, product, cart, order, payment,   │
                     │      notification on 127.0.0.1:4001-4006    │
                     └─────────────────────────────────────────────┘
                        │ TLS        │ TLS       │ TLS       │ TLS
                       Neon       Atlas      Upstash    CloudAMQP
```

> **Why one container for seven microservices?** Render's free services can't talk over a private
> network. Seven separate services would all need public URLs, and the internal ones trust the
> identity headers the gateway adds, so anyone could call them directly pretending to be an admin.
> Running them together lets only the gateway listen publicly. The internal services listen on
> `127.0.0.1` and are unreachable from outside. The code is still seven independent services with
> their own databases; see [`deploy/start.cjs`](../deploy/start.cjs).

**Pick the same region everywhere** so the services talk over short distances. This guide uses
**Singapore** (AWS `ap-southeast-1`), the closest to India that every provider offers for free. If
a provider's free plan doesn't offer Singapore, pick the nearest one it does offer.

**Keep a notes file open** (or better, your password manager). You'll collect six connection
strings, and each contains a password. Never paste them into chat, issues or commits.

---

## Step 0 - Push the code

Render and Vercel deploy straight from your GitHub repository, so commit and push everything
first:

```powershell
git push
```

Then create your local production settings file. It's git-ignored, so your real passwords stay on
your machine:

```powershell
Copy-Item .env.production.example .env.production
```

Open `.env.production` in VS Code. You'll fill it in as you go.

---

## Step 1 - Neon (PostgreSQL)

1. Go to **https://neon.com** → **Sign up** → continue with GitHub.
2. Create a project:
   - Name: `shopsphere`
   - Postgres version: the default (17 or newer)
   - Region: **AWS Asia Pacific (Singapore)**
3. Create the three databases (one per service, "database per service"):
   - Left menu → **Databases** → **New database**.
   - Create `auth_db`, then `order_db`, then `payment_db`, each owned by the default
     `neondb_owner` role.
4. Get the connection string: project **Dashboard** → **Connect**.
   - Database: `auth_db`.
   - Switch **Connection pooling OFF**. The host must **not** contain `-pooler`. (Our migration
     runner holds a session-level lock, which a transaction pooler can't guarantee.)
   - Copy the string. It looks like
     `postgresql://neondb_owner:abc123@ep-cool-name-123456.ap-southeast-1.aws.neon.tech/auth_db?sslmode=require&channel_binding=require`.
5. In `.env.production`, paste it as `AUTH_DATABASE_URL` and **delete everything from the `?`
   onwards**. TLS is still enforced: `DATABASE_SSL=true` makes the services require TLS and verify
   Neon's certificate.
6. Copy the same line twice more. Change only the database name at the end, to `order_db` for
   `ORDER_DATABASE_URL` and to `payment_db` for `PAYMENT_DATABASE_URL`.

Free plan facts: the compute sleeps after 5 idle minutes and wakes in about a second. There are
100 compute-hours per month and 1 GB of storage per project.

---

## Step 2 - MongoDB Atlas (product catalog)

1. Go to **https://www.mongodb.com/cloud/atlas/register** → sign up (Google/GitHub is fine).
2. Create a cluster → choose **M0 / Free**:
   - Provider: **AWS**, Region: **Singapore (ap-southeast-1)**
   - Name: `shopsphere`
3. **Create a database user.** Atlas usually asks you right away; otherwise go to Security →
   **Database Access** → **Add New Database User**.
   - Authentication: Password.
   - Username: `shopsphere`.
   - Click **Autogenerate Secure Password** and copy it. Generated passwords contain only letters
     and digits, so they're safe inside a URL.
   - Role: **Read and write to any database**.
4. **Allow network access:** Security → **Network Access** → **Add IP Address** → **Allow access
   from anywhere** (`0.0.0.0/0`) → Confirm.
   > Render's free plan has no fixed outgoing IP address, so we can't allowlist one. The strong
   > generated password and TLS protect the database instead. On a paid plan you would allowlist
   > Render's static IPs.
5. Get the connection string: **Database** → your cluster → **Connect** → **Drivers** (Node.js).
   Copy it; it looks like
   `mongodb+srv://shopsphere:<db_password>@shopsphere.abcde.mongodb.net/?retryWrites=true&w=majority&appName=shopsphere`.
6. Paste it as `PRODUCT_MONGO_URL`. Then:
   - Replace `<db_password>` with the password from step 3.
   - Add the database name **`product_db` between the `/` and the `?`**:
     `...mongodb.net/product_db?retryWrites=true&w=majority&appName=shopsphere`.

---

## Step 3 - Upstash (Redis)

1. Go to **https://upstash.com** → sign up → **Redis** → **Create Database**.
   - Name: `shopsphere`.
   - Primary region: **AWS ap-southeast-1 (Singapore)**.
   - Plan: **Free**.
   - Leave **Eviction OFF**: carts live in Redis and must not be deleted to free memory.
2. On the database page, find the connection details for Node/ioredis (the **Connect** section).
   Copy the `rediss://default:PASSWORD@xxxx.upstash.io:6379` URL. Note the two `s`s: `rediss`
   means TLS.
3. Paste it as `REDIS_URL`.

Free plan facts: 500K commands per month and 256 MB of storage. The demo uses a few commands per
page view.

---

## Step 4 - CloudAMQP (RabbitMQ)

1. Go to **https://www.cloudamqp.com** → sign up → **Create New Instance**.
   - Name: `shopsphere`.
   - Plan: **Little Lemur (Free)**. Make sure it's **RabbitMQ**, not LavinMQ.
   - Region: **AWS ap-southeast-1 (Singapore)** if offered, otherwise the nearest available.
2. Open the instance → **Details** → copy the **AMQP URL**. It starts with `amqps://` (TLS) and
   looks like `amqps://abcdefg:PASSWORD@xxx.rmq.cloudamqp.com/abcdefg`.
3. Paste it as `RABBITMQ_URL`.

Free plan facts: 1M messages per month, 20 connections (we use 4) and 100 queues (we use about 10).

---

## Step 5 - Seed the cloud databases (from your laptop)

1. In `.env.production`, set **`SEED_ADMIN_PASSWORD`** to a strong password of your own:

   ```powershell
   node -e "console.log(require('crypto').randomBytes(18).toString('base64url'))"
   ```

   Save it in your password manager. This is the **only** way to get an admin account: there's
   deliberately no API for it. Leave the demo account values as they are. The demo account is
   public on purpose, because the login page has a "Use the demo account" button.

2. Run:

   ```powershell
   npm run seed:prod
   ```

   The script first prints the hosts it's about to write to (never the passwords), then creates
   the tables, the admin and demo accounts, and the 22 products. Success looks like:

   ```text
   seeded admin admin@shopsphere.dev
   seeded user  demo@shopsphere.dev
   seeded products: 22 inserted, 0 updated
   ```

   This also tests the Neon, Atlas and Upstash connection strings before anything is deployed. It's
   safe to run again at any time; it refills stock and resets both passwords.

---

## Step 6 - Render (the backend)

1. Go to **https://render.com** → **Sign up with GitHub**. When asked, give Render access to your
   ShopSphere repository.
2. **New** → **Blueprint** → select the ShopSphere repository, branch `main`.
3. Render reads [`render.yaml`](../render.yaml) and shows **one web service, `shopsphere-api`**.
   It asks for the values marked `sync: false`. Paste them from `.env.production`:
   - `AUTH_DATABASE_URL`, `ORDER_DATABASE_URL`, `PAYMENT_DATABASE_URL`
   - `PRODUCT_MONGO_URL`, `REDIS_URL`, `RABBITMQ_URL`
   - `CORS_ORIGIN`: use `https://example.invalid` for now. You'll set the real Vercel URL in
     step 8.

   You don't need to provide `JWT_ACCESS_SECRET` and `INTERNAL_SERVICE_TOKEN`: Render generates
   long random values for them (`generateValue: true`), so nobody, including you, ever needs to
   see them.

4. Click **Apply**. The first build takes about 5-10 minutes; watch it in the service's **Logs**
   tab. It's done when you see seven `... listening on ...` lines and `Your service is live`.
5. Copy the service URL from the top of the page, e.g. `https://shopsphere-api.onrender.com`. If
   the name is taken, Render adds a suffix. Check it in a browser:
   - `https://shopsphere-api.onrender.com/health`: `"status": "ok"`
   - `https://shopsphere-api.onrender.com/docs`: the Swagger UI

> **Free plan behaviour:** after 15 minutes without traffic the service sleeps. The next visitor
> waits about 30-60 seconds while it boots, and the frontend shows a "Waking up the server…"
> banner during that time. We deliberately **don't** use a "keep-alive" pinger: it would keep
> Neon's compute awake around the clock and use up its free compute-hours.

---

## Step 7 - Vercel (the frontend)

1. Go to **https://vercel.com** → **Sign up** → **Hobby** → continue with GitHub.
2. **Add New…** → **Project** → **Import** the ShopSphere repository.
3. Configure the project:
   - **Project Name:** e.g. `shopsphere-<yourname>`. This becomes the URL
     `https://shopsphere-<yourname>.vercel.app`.
   - **Root Directory:** click **Edit** → choose **`frontend`**. Everything else (install, build,
     output) comes from [`frontend/vercel.json`](../frontend/vercel.json).
   - **Environment Variables:** add `VITE_API_URL` = `https://shopsphere-api.onrender.com/api`
     (your Render URL followed by `/api`, with no trailing slash).
4. Click **Deploy** (about 1-2 minutes) and copy the production URL.

> `VITE_API_URL` is inserted into the JavaScript bundle **at build time** and is visible to
> everyone. That's fine for a URL, but never put a secret in a `VITE_` variable. If you change it
> later, you must **redeploy**.

---

## Step 8 - Connect the two (CORS)

The API only accepts browser requests from origins on its allowlist.

1. Render → `shopsphere-api` → **Environment** → edit `CORS_ORIGIN` → set it to your Vercel URL,
   e.g. `https://shopsphere-yourname.vercel.app`. Use exactly `https://`, no trailing slash, no
   path.
2. **Save Changes**. Render redeploys automatically (about 1-2 minutes).

---

## Step 9 - Verify

Run the smoke test from your laptop with your two URLs:

```powershell
node scripts/smoke-test.mjs https://shopsphere-api.onrender.com https://shopsphere-yourname.vercel.app
```

It wakes the server if needed. It should end with `14 passed, 0 failed`.

Then click through the live site yourself:

- Log in with **"Use the demo account"**.
- Add to cart → place order → pay with the "always succeeds" card, and watch the order turn
  **Paid**.
- Log in as the admin (your own password from step 5) → **Admin** → mark that order shipped.

Your live demo URL for the resume is the **Vercel URL**.

---

## Day-to-day

- **Deploying changes:** just `git push` to `main`.
  - Vercel rebuilds the frontend automatically.
  - Render rebuilds the backend automatically, but only when backend files changed (`buildFilter`
    in `render.yaml`).
  - CI builds the same Docker image on every push, so a broken `Dockerfile` is caught before
    Render tries to deploy it.
- **Reset the demo data** (stock running low, junk orders): `npm run seed:prod`.
- **Logs:** Render → `shopsphere-api` → **Logs**. Each line is JSON with a `service` field, so
  you can filter by service.
- **Rotate a leaked secret:**
  - Database passwords: change the password at the provider, then update the variable in Render
    and in `.env.production`.
  - `JWT_ACCESS_SECRET`: click **Generate** in Render. Everyone is logged out once their 15-minute
    access token expires.

## Troubleshooting

| Symptom                                                             | Cause / fix                                                                                                 |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Render deploy fails with `Missing required environment variable: X` | Add `X` in Render → Environment.                                                                            |
| Browser console: `blocked by CORS policy`                           | `CORS_ORIGIN` on Render must equal the Vercel URL **exactly** (`https://`, no trailing `/`).                |
| Site loads but every request fails                                  | `VITE_API_URL` is wrong or missing. Fix it in Vercel → Settings → Environment Variables, then **Redeploy**. |
| Refreshing `/orders` on Vercel gives 404                            | The Root Directory isn't `frontend`, so `vercel.json` (with the SPA rewrite) wasn't used.                   |
| Vercel build: `npm ci` can't find the lockfile                      | Vercel → Settings → Build → enable **Include files outside the Root Directory**.                            |
| `MongoServerError: bad auth`                                        | Wrong Atlas user or password, or `<db_password>` wasn't replaced.                                           |
| Mongo connection timeouts                                           | Atlas → Network Access must include `0.0.0.0/0`.                                                            |
| Postgres TLS / connection errors, or migrations hang                | Use Neon's **direct** host (no `-pooler`), without the `?...` part, and keep `DATABASE_SSL=true`.           |
| Upstash: `max requests limit exceeded`                              | Free monthly command quota is used up; it resets monthly.                                                   |
| First visit takes ~1 minute                                         | Normal: the free Render service was asleep.                                                                 |
