/**
 * PRODUCT MODEL - the shape of a product document in MongoDB.
 *
 * MONEY RULE: never store prices as floating-point numbers. In JavaScript
 * 0.1 + 0.2 === 0.30000000000000004, and those tiny errors add up in carts and
 * invoices. We store INTEGER CENTS (the smallest currency unit, e.g. paise):
 * Rs 499.99 is stored as 49999. The frontend divides by 100 only for display.
 */

import { Schema, model, type InferSchemaType } from "mongoose";

const productSchema = new Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 120 },
    description: { type: String, default: "", trim: true, maxlength: 2000 },
    priceCents: {
      type: Number,
      required: true,
      min: 0,
      validate: { validator: Number.isInteger, message: "priceCents must be an integer" },
    },
    category: { type: String, required: true, trim: true, lowercase: true, maxlength: 50 },
    imageUrl: { type: String, default: "" },
    stock: {
      type: Number,
      required: true,
      min: 0,
      default: 0,
      validate: { validator: Number.isInteger, message: "stock must be an integer" },
    },
    /**
     * SOFT DELETE: "deleting" a product just sets isActive=false. Old orders still
     * point at this product id, and order history must keep working - so we hide
     * the product from the shop instead of erasing it.
     */
    isActive: { type: Boolean, default: true },
  },
  {
    // Adds createdAt / updatedAt fields, maintained automatically.
    timestamps: true,
  },
);

/**
 * INDEXES - without them, MongoDB scans EVERY document for each query ("COLLSCAN").
 * With them, it jumps straight to matching documents, like a book's index.
 * Rule of thumb: index the fields you FILTER and SORT by.
 */

// TEXT INDEX powers keyword search (`$text`). Words are "stemmed", so a search for
// "running" also matches "run". Weights: a match in the name counts 5x more than
// one in the description when ranking results by relevance.
productSchema.index(
  { name: "text", description: "text", category: "text" },
  { weights: { name: 5, category: 3, description: 1 }, name: "product_text_search" },
);

// COMPOUND INDEXES matching our most common queries: "active products in a
// category, sorted by price" and "active products, newest first".
productSchema.index({ isActive: 1, category: 1, priceCents: 1 });
productSchema.index({ isActive: 1, createdAt: -1 });

/** TypeScript type generated FROM the schema - one source of truth. */
export type ProductDoc = InferSchemaType<typeof productSchema>;

export const Product = model("Product", productSchema);
