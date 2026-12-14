/**
 * SMOKE TEST - "is the deployed system actually working end to end?"
 *
 *   node scripts/smoke-test.mjs https://shopsphere-api.onrender.com [https://your-site.vercel.app]
 *
 * Walks through one real customer journey via the PUBLIC gateway only:
 * health, docs, CORS, login, products, cart, checkout, payment (+ idempotent
 * replay), the RabbitMQ event that marks the order paid, and notifications.
 * Uses the public demo account, so it's safe to run against production
 * (it leaves one small paid order in the demo account's history).
 *
 * The first run after the server slept can take a minute (cold start).
 */

const API = (process.argv[2] ?? "http://localhost:4000").replace(/\/$/, "");
const SITE = process.argv[3]?.replace(/\/$/, "");
const DEMO = { email: "demo@shopsphere.dev", password: "Demo@12345" };

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) passed++;
  else failed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `  -> ${detail}`}`);
}

async function call(path, { method = "GET", body, token, headers = {} } = {}) {
  const res = await fetch(`${API}/api${path}`, {
    method,
    headers: {
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = text;
  }
  return { status: res.status, body: json, headers: res.headers };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function poll(fn, until, tries = 30) {
  let value;
  for (let i = 0; i < tries; i++) {
    value = await fn();
    if (until(value)) return value;
    await sleep(1000);
  }
  return value;
}

console.log(`Smoke testing ${API}${SITE ? ` (site ${SITE})` : ""}\n`);

// 1. Wake the server (free tier sleeps) and check the basics.
// While the server boots, connections can be refused or dropped: keep retrying.
const started = Date.now();
let live = { status: 0 };
while (live.status !== 200 && Date.now() - started < 120_000) {
  live = await fetch(`${API}/health/live`).catch(() => ({ status: 0 }));
  if (live.status !== 200) await sleep(2000);
}
console.log(`(gateway answered after ${((Date.now() - started) / 1000).toFixed(1)} s)`);
check("gateway is live", live.status === 200, `no answer for 2 minutes (${live.status})`);
if (live.status !== 200) process.exit(1);
const ready = await poll(
  () => call("/products/categories"),
  (r) => r.status === 200,
);
check("services ready (product catalog answers)", ready.status === 200, ready.status);
check("API docs served", (await fetch(`${API}/openapi.json`)).status === 200);

if (SITE) {
  const cors = await fetch(`${API}/api/products?limit=1`, { headers: { Origin: SITE } });
  check(
    "CORS allows the frontend's origin",
    cors.headers.get("access-control-allow-origin") === SITE,
    `got ${cors.headers.get("access-control-allow-origin")} - check CORS_ORIGIN on Render`,
  );
}
const evil = await fetch(`${API}/api/products?limit=1`, {
  headers: { Origin: "https://evil.example" },
});
check("CORS rejects unknown origins", evil.headers.get("access-control-allow-origin") === null);

// 2. Security: forged identity headers must not work without a token.
const forged = await call("/orders", { headers: { "x-user-id": "x", "x-user-role": "admin" } });
check("forged x-user-* headers are rejected (401)", forged.status === 401, forged.status);

// 3. Customer journey with the demo account.
const login = await call("/auth/login", { method: "POST", body: DEMO });
check("demo account logs in", login.status === 200, JSON.stringify(login.body));
if (login.status !== 200) {
  console.log("\nCannot continue without a login - did you run `npm run seed:prod`?");
  process.exit(1);
}
const token = login.body.accessToken;

const list = await call("/products?limit=50");
const product = list.body.items?.find((p) => p.stock > 5);
check("catalog has products in stock", Boolean(product), "run `npm run seed:prod`");
if (!product) process.exit(1);

await call("/cart", { method: "DELETE", token });
const add = await call("/cart/items", {
  method: "POST",
  token,
  body: { productId: product.id, quantity: 1 },
});
check("add to cart", add.status === 201, JSON.stringify(add.body));

const order = await call("/orders", { method: "POST", token, body: {} });
check("checkout creates a pending order", order.status === 201, JSON.stringify(order.body));

const key = crypto.randomUUID();
const payBody = { orderId: order.body.id, method: "mock_success" };
const pay = await call("/payments", {
  method: "POST",
  token,
  headers: { "Idempotency-Key": key },
  body: payBody,
});
check("payment succeeds", pay.body?.status === "succeeded", JSON.stringify(pay.body));
const replay = await call("/payments", {
  method: "POST",
  token,
  headers: { "Idempotency-Key": key },
  body: payBody,
});
check(
  "retry with the same Idempotency-Key is replayed, not charged twice",
  replay.headers.get("idempotent-replayed") === "true" && replay.body.id === pay.body.id,
);

const paid = await poll(
  () => call(`/orders/${order.body.id}`, { token }),
  (r) => r.body?.status === "paid",
);
check(
  "order becomes 'paid' via the RabbitMQ event",
  paid.body?.status === "paid",
  paid.body?.status,
);

const notes = await poll(
  () => call("/notifications", { token }),
  (r) => (r.body.items ?? []).filter((n) => n.orderId === order.body.id).length >= 2,
);
check(
  "notifications delivered",
  (notes.body.items ?? []).filter((n) => n.orderId === order.body.id).length >= 2,
);

await call("/auth/logout", { method: "POST", body: { refreshToken: login.body.refreshToken } });

console.log(`\n${passed} passed, ${failed} failed`);
process.exitCode = failed ? 1 : 0;
