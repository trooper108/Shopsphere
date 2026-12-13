/**
 * OPENAPI 3 SPECIFICATION of the public API (everything behind /api).
 *
 * OpenAPI = a standard, machine-readable description of a REST API: paths,
 * parameters, request bodies, responses and auth. From this one document:
 *   - Swagger UI renders interactive docs at /docs ("Try it out" sends real requests),
 *   - tools can generate typed API clients, mocks and contract tests.
 *
 * It's written by hand as a TypeScript object (no annotations scattered over the
 * code). Trade-off: you must update it when an endpoint changes - the integration
 * tests catch behaviour drift, a quick look at /docs catches doc drift.
 */

type Json = Record<string, unknown>;

// ---------------------------------------------------------------- helpers

const ref = (name: string) => ({ $ref: `#/components/schemas/${name}` });
const json = (schema: Json) => ({ content: { "application/json": { schema } } });
const body = (schema: Json) => ({ required: true, ...json(schema) });
const ok = (description: string, schema?: Json) => ({
  description,
  ...(schema && json(schema)),
});
const error = (description: string) => ({ description, ...json(ref("Error")) });
const secured = [{ bearerAuth: [] }];

const uuidPath = (name: string) => ({
  name,
  in: "path",
  required: true,
  schema: { type: "string", format: "uuid" },
});
const pagination = [
  { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
  { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
];

const common = {
  400: error("Validation failed (see error.details)"),
  401: error("Missing, invalid or expired access token"),
  429: error("Rate limit exceeded (see Retry-After header)"),
};

// ---------------------------------------------------------------- spec

export const openApiSpec = {
  openapi: "3.0.3",
  info: {
    title: "ShopSphere API",
    version: "1.0.0",
    description:
      "E-commerce microservices behind one API gateway.\n\n" +
      "**Try it:** call `POST /auth/login` with `demo@shopsphere.dev` / `Demo@12345`, copy the " +
      "`accessToken`, click **Authorize** and paste it.\n\n" +
      "Prices are integer **cents** (paise): `49900` = ₹499.00. Every error has the shape " +
      "`{ error: { code, message, details? } }`.",
  },
  servers: [{ url: "/api", description: "Through the gateway" }],
  tags: [
    { name: "Auth" },
    { name: "Products" },
    { name: "Cart" },
    { name: "Orders" },
    { name: "Payments" },
    { name: "Notifications" },
  ],
  components: {
    securitySchemes: {
      bearerAuth: { type: "http", scheme: "bearer", bearerFormat: "JWT" },
    },
    schemas: {
      Error: {
        type: "object",
        properties: {
          error: {
            type: "object",
            properties: {
              code: { type: "string", example: "VALIDATION_ERROR" },
              message: { type: "string" },
              details: {},
              requestId: { type: "string" },
            },
          },
        },
      },
      User: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          email: { type: "string", format: "email" },
          name: { type: "string" },
          role: { type: "string", enum: ["user", "admin"] },
          createdAt: { type: "string", format: "date-time" },
        },
      },
      Tokens: {
        type: "object",
        properties: {
          accessToken: { type: "string", description: "JWT, valid 15 minutes" },
          refreshToken: { type: "string", description: "Opaque, single use, valid 7 days" },
          expiresIn: { type: "integer", example: 900 },
        },
      },
      AuthResult: {
        allOf: [ref("Tokens"), { type: "object", properties: { user: ref("User") } }],
      },
      Product: {
        type: "object",
        properties: {
          id: { type: "string", example: "65a1b2c3d4e5f6a7b8c9d0e1" },
          name: { type: "string" },
          description: { type: "string" },
          priceCents: { type: "integer", example: 49900 },
          category: { type: "string" },
          imageUrl: { type: "string" },
          stock: { type: "integer" },
        },
      },
      ProductInput: {
        type: "object",
        required: ["name", "priceCents", "category"],
        properties: {
          name: { type: "string", maxLength: 120 },
          description: { type: "string", maxLength: 2000 },
          priceCents: { type: "integer", minimum: 0 },
          category: { type: "string" },
          imageUrl: { type: "string", description: "http(s) URL or empty" },
          stock: { type: "integer", minimum: 0 },
        },
      },
      Cart: {
        type: "object",
        properties: {
          items: {
            type: "array",
            items: {
              type: "object",
              properties: {
                productId: { type: "string" },
                name: { type: "string" },
                imageUrl: { type: "string" },
                priceCents: { type: "integer", description: "Live price, re-read every time" },
                quantity: { type: "integer" },
                lineTotalCents: { type: "integer" },
                inStock: { type: "boolean" },
              },
            },
          },
          itemCount: { type: "integer", description: "Total units" },
          totalCents: { type: "integer" },
        },
      },
      OrderStatus: {
        type: "string",
        enum: ["pending", "paid", "shipped", "delivered", "cancelled"],
      },
      Order: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          userId: { type: "string" },
          status: ref("OrderStatus"),
          totalCents: { type: "integer" },
          currency: { type: "string", example: "INR" },
          items: { type: "array", items: { type: "object" } },
          history: { type: "array", items: { type: "object" } },
          createdAt: { type: "string", format: "date-time" },
          updatedAt: { type: "string", format: "date-time" },
        },
      },
      Payment: {
        type: "object",
        properties: {
          id: { type: "string", format: "uuid" },
          orderId: { type: "string", format: "uuid" },
          amountCents: { type: "integer" },
          currency: { type: "string" },
          status: { type: "string", enum: ["succeeded", "failed"] },
          method: { type: "string" },
          failureReason: { type: "string", nullable: true },
        },
      },
      Notification: {
        type: "object",
        properties: {
          id: { type: "string" },
          type: { type: "string", example: "payment.succeeded" },
          title: { type: "string" },
          message: { type: "string" },
          orderId: { type: "string" },
          createdAt: { type: "string", format: "date-time" },
        },
      },
    },
  },
  paths: {
    // ---------------------------------------------------------------- auth
    "/auth/register": {
      post: {
        tags: ["Auth"],
        summary: "Create an account (role is always 'user')",
        requestBody: body({
          type: "object",
          required: ["email", "password", "name"],
          properties: {
            email: { type: "string", format: "email" },
            password: { type: "string", minLength: 8, description: "8 chars to 72 bytes" },
            name: { type: "string" },
          },
        }),
        responses: {
          201: ok("Registered and logged in", ref("AuthResult")),
          409: error("EMAIL_TAKEN"),
          400: common[400],
          429: common[429],
        },
      },
    },
    "/auth/login": {
      post: {
        tags: ["Auth"],
        summary: "Log in (strict rate limit per IP)",
        requestBody: body({
          type: "object",
          required: ["email", "password"],
          properties: {
            email: { type: "string", example: "demo@shopsphere.dev" },
            password: { type: "string", example: "Demo@12345" },
          },
        }),
        responses: {
          200: ok("Logged in", ref("AuthResult")),
          401: error("INVALID_CREDENTIALS"),
          429: common[429],
        },
      },
    },
    "/auth/refresh": {
      post: {
        tags: ["Auth"],
        summary: "Exchange a refresh token for a new pair (rotation + reuse detection)",
        requestBody: body({
          type: "object",
          required: ["refreshToken"],
          properties: { refreshToken: { type: "string" } },
        }),
        responses: {
          200: ok("New token pair", ref("Tokens")),
          401: error("INVALID_REFRESH_TOKEN (reuse revokes the whole session)"),
        },
      },
    },
    "/auth/logout": {
      post: {
        tags: ["Auth"],
        summary: "Revoke a refresh token",
        requestBody: body({
          type: "object",
          required: ["refreshToken"],
          properties: { refreshToken: { type: "string" } },
        }),
        responses: { 204: { description: "Logged out" } },
      },
    },
    "/auth/me": {
      get: {
        tags: ["Auth"],
        summary: "Current user's profile",
        security: secured,
        responses: {
          200: ok("Profile", { type: "object", properties: { user: ref("User") } }),
          401: common[401],
        },
      },
    },
    // ---------------------------------------------------------------- products
    "/products": {
      get: {
        tags: ["Products"],
        summary: "List / search products (cached in Redis, see X-Cache header)",
        parameters: [
          { name: "q", in: "query", schema: { type: "string" }, description: "Full-text search" },
          { name: "category", in: "query", schema: { type: "string" } },
          { name: "minPriceCents", in: "query", schema: { type: "integer" } },
          { name: "maxPriceCents", in: "query", schema: { type: "integer" } },
          {
            name: "sort",
            in: "query",
            schema: { type: "string", enum: ["newest", "price_asc", "price_desc", "relevance"] },
          },
          ...pagination,
        ],
        responses: {
          200: ok("A page of products", {
            type: "object",
            properties: {
              items: { type: "array", items: ref("Product") },
              page: { type: "integer" },
              limit: { type: "integer" },
              total: { type: "integer" },
              totalPages: { type: "integer" },
            },
          }),
          400: common[400],
        },
      },
      post: {
        tags: ["Products"],
        summary: "Create a product (admin)",
        security: secured,
        requestBody: body(ref("ProductInput")),
        responses: {
          201: ok("Created", ref("Product")),
          400: common[400],
          401: common[401],
          403: error("Admin only"),
        },
      },
    },
    "/products/categories": {
      get: {
        tags: ["Products"],
        summary: "Distinct categories",
        responses: { 200: ok("Categories", { type: "array", items: { type: "string" } }) },
      },
    },
    "/products/{id}": {
      parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
      get: {
        tags: ["Products"],
        summary: "Get one product",
        responses: { 200: ok("Product", ref("Product")), 404: error("Not found") },
      },
      patch: {
        tags: ["Products"],
        summary: "Update a product (admin)",
        security: secured,
        requestBody: body({ ...ref("ProductInput") }),
        responses: {
          200: ok("Updated", ref("Product")),
          403: error("Admin only"),
          404: error("Not found"),
        },
      },
      delete: {
        tags: ["Products"],
        summary: "Soft-delete a product (admin)",
        security: secured,
        responses: { 204: { description: "Deleted" }, 403: error("Admin only") },
      },
    },
    // ---------------------------------------------------------------- cart
    "/cart": {
      get: {
        tags: ["Cart"],
        summary: "My cart (prices refreshed from the product service)",
        security: secured,
        responses: { 200: ok("Cart", ref("Cart")), 401: common[401] },
      },
      delete: {
        tags: ["Cart"],
        summary: "Empty my cart",
        security: secured,
        responses: { 204: { description: "Emptied" } },
      },
    },
    "/cart/items": {
      post: {
        tags: ["Cart"],
        summary: "Add a product (adds to the existing quantity)",
        security: secured,
        requestBody: body({
          type: "object",
          required: ["productId", "quantity"],
          properties: {
            productId: { type: "string" },
            quantity: { type: "integer", minimum: 1, maximum: 99 },
          },
        }),
        responses: {
          201: ok("Updated cart", ref("Cart")),
          400: common[400],
          409: error("OUT_OF_STOCK"),
        },
      },
    },
    "/cart/items/{productId}": {
      parameters: [{ name: "productId", in: "path", required: true, schema: { type: "string" } }],
      put: {
        tags: ["Cart"],
        summary: "Set a product's quantity",
        security: secured,
        requestBody: body({
          type: "object",
          required: ["quantity"],
          properties: { quantity: { type: "integer", minimum: 1, maximum: 99 } },
        }),
        responses: { 200: ok("Updated cart", ref("Cart")) },
      },
      delete: {
        tags: ["Cart"],
        summary: "Remove a product",
        security: secured,
        responses: { 200: ok("Updated cart", ref("Cart")) },
      },
    },
    // ---------------------------------------------------------------- orders
    "/orders": {
      post: {
        tags: ["Orders"],
        summary: "Checkout: turn my cart into an order (reserves stock)",
        security: secured,
        responses: {
          201: ok("Order created (status pending)", ref("Order")),
          400: error("EMPTY_CART"),
          409: error("OUT_OF_STOCK"),
        },
      },
      get: {
        tags: ["Orders"],
        summary: "My orders (admins: scope=all)",
        security: secured,
        parameters: [
          ...pagination,
          { name: "status", in: "query", schema: ref("OrderStatus") },
          { name: "scope", in: "query", schema: { type: "string", enum: ["mine", "all"] } },
        ],
        responses: { 200: ok("A page of orders") },
      },
    },
    "/orders/{id}": {
      parameters: [uuidPath("id")],
      get: {
        tags: ["Orders"],
        summary: "One of my orders, with status history",
        security: secured,
        responses: {
          200: ok("Order", ref("Order")),
          404: error("Not found (also for other users' orders)"),
        },
      },
    },
    "/orders/{id}/cancel": {
      parameters: [uuidPath("id")],
      post: {
        tags: ["Orders"],
        summary: "Cancel my order (pending or paid); stock is returned via an event",
        security: secured,
        requestBody: { ...json({ type: "object", properties: { reason: { type: "string" } } }) },
        responses: { 200: ok("Cancelled", ref("Order")), 409: error("INVALID_TRANSITION") },
      },
    },
    "/orders/{id}/status": {
      parameters: [uuidPath("id")],
      patch: {
        tags: ["Orders"],
        summary: "Move an order along the state machine (admin)",
        security: secured,
        requestBody: body({
          type: "object",
          required: ["status"],
          properties: { status: ref("OrderStatus"), reason: { type: "string" } },
        }),
        responses: {
          200: ok("Updated", ref("Order")),
          403: error("Admin only"),
          409: error("INVALID_TRANSITION"),
        },
      },
    },
    // ---------------------------------------------------------------- payments
    "/payments": {
      post: {
        tags: ["Payments"],
        summary: "Pay for an order (mock provider, idempotent)",
        security: secured,
        parameters: [
          {
            name: "Idempotency-Key",
            in: "header",
            required: true,
            description:
              "Unique per payment attempt (8-100 chars: letters, digits, - and _). Retrying with " +
              "the same key replays the first response (header Idempotent-Replayed: true).",
            schema: { type: "string", example: "b6f1c1f0-2d6a-4f3e-9a51-6d3c2f7e8a90" },
          },
        ],
        requestBody: body({
          type: "object",
          required: ["orderId", "method"],
          properties: {
            orderId: { type: "string", format: "uuid" },
            method: { type: "string", enum: ["mock_success", "mock_decline"] },
          },
        }),
        responses: {
          201: ok("Payment succeeded; the order becomes paid via an event", ref("Payment")),
          400: error("IDEMPOTENCY_KEY_REQUIRED / validation"),
          402: error("PAYMENT_DECLINED"),
          409: error("ORDER_NOT_PAYABLE / ALREADY_PAID / REQUEST_IN_PROGRESS"),
          422: error("IDEMPOTENCY_KEY_REUSED with a different body"),
        },
      },
      get: {
        tags: ["Payments"],
        summary: "My payments",
        security: secured,
        parameters: [{ name: "orderId", in: "query", schema: { type: "string", format: "uuid" } }],
        responses: {
          200: ok("Payments", {
            type: "object",
            properties: { items: { type: "array", items: ref("Payment") } },
          }),
        },
      },
    },
    // ---------------------------------------------------------------- notifications
    "/notifications": {
      get: {
        tags: ["Notifications"],
        summary: "My newest 50 in-app notifications",
        security: secured,
        responses: {
          200: ok("Notifications", {
            type: "object",
            properties: { items: { type: "array", items: ref("Notification") } },
          }),
          401: common[401],
        },
      },
    },
  },
};
