/**
 * UNIT TESTS: product input validation - our defence against NoSQL injection,
 * stored XSS and absurd values.
 */

import {
  createProductSchema,
  listQuerySchema,
  objectIdSchema,
  updateProductSchema,
} from "../../src/schemas";

describe("listQuerySchema", () => {
  it("coerces query strings and applies defaults", () => {
    expect(listQuerySchema.parse({ page: "2" })).toMatchObject({ page: 2, limit: 12 });
  });

  it("blocks NoSQL operator injection (?category[$ne]=x)", () => {
    expect(listQuerySchema.safeParse({ category: { $ne: "x" } }).success).toBe(false);
  });

  it("blocks HTTP parameter pollution (?page=1&page=2)", () => {
    expect(listQuerySchema.safeParse({ page: ["1", "2"] }).success).toBe(false);
  });

  it("caps the page size", () => {
    expect(listQuerySchema.safeParse({ limit: "1000000" }).success).toBe(false);
  });

  it("rejects min price greater than max price", () => {
    expect(listQuerySchema.safeParse({ minPriceCents: "500", maxPriceCents: "100" }).success).toBe(
      false,
    );
  });
});

describe("createProductSchema", () => {
  const valid = { name: "Mug", priceCents: 49900, category: "Kitchen" };

  it("accepts a minimal product and fills defaults", () => {
    expect(createProductSchema.parse(valid)).toMatchObject({
      category: "kitchen",
      stock: 0,
      imageUrl: "",
    });
  });

  it.each([
    ["fractional cents", { priceCents: 10.5 }],
    ["a negative price", { priceCents: -1 }],
    ["a javascript: image URL (stored XSS)", { imageUrl: "javascript:alert(1)" }],
    ["an unknown field", { isAdminPick: true }],
  ])("rejects %s", (_label, override) => {
    expect(createProductSchema.safeParse({ ...valid, ...override }).success).toBe(false);
  });
});

describe("updateProductSchema / objectIdSchema", () => {
  it("rejects an empty PATCH body", () => {
    expect(updateProductSchema.safeParse({}).success).toBe(false);
  });

  it("only accepts 24-hex-character ids", () => {
    expect(objectIdSchema.safeParse("65a1b2c3d4e5f6a7b8c9d0e1").success).toBe(true);
    expect(objectIdSchema.safeParse("1 OR 1=1").success).toBe(false);
  });
});
