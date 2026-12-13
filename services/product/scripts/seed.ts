/**
 * SEED SCRIPT - fills the catalog with sample products.
 *
 *   npm run seed -w @shopsphere/product             -> upsert sample products (safe to re-run)
 *   npm run seed -w @shopsphere/product -- --reset  -> delete ALL products first
 *
 * "Upsert by name" = update if a product with this name exists, insert otherwise.
 * Running it twice never creates duplicates (it's IDEMPOTENT).
 */

import mongoose from "mongoose";
import { productCache, redis } from "../src/cache";
import { connectMongo } from "../src/db/mongo";
import { Product } from "../src/models/Product";

/** Stable placeholder image per product (picsum.photos serves free sample photos). */
const img = (seed: string) => `https://picsum.photos/seed/${seed}/600/400`;

// Prices are in PAISE (integer cents): 4999900 = Rs 49,999.00
const products = [
  // electronics
  {
    name: "Aurora Laptop 14",
    category: "electronics",
    priceCents: 6499900,
    stock: 15,
    description: "Lightweight 14-inch laptop with 16 GB RAM, 512 GB SSD and all-day battery life.",
  },
  {
    name: "Nimbus Wireless Earbuds",
    category: "electronics",
    priceCents: 349900,
    stock: 80,
    description:
      "Active noise cancelling earbuds with 30-hour battery and a pocket-size charging case.",
  },
  {
    name: "Pixelview 27 Monitor",
    category: "electronics",
    priceCents: 1899900,
    stock: 25,
    description: "27-inch QHD IPS monitor, 165 Hz refresh rate, adjustable stand.",
  },
  {
    name: "Volt Mechanical Keyboard",
    category: "electronics",
    priceCents: 549900,
    stock: 40,
    description: "Hot-swappable mechanical keyboard with tactile switches and RGB backlight.",
  },
  {
    name: "Orbit Smartwatch",
    category: "electronics",
    priceCents: 1299900,
    stock: 30,
    description: "Fitness tracking smartwatch with heart-rate monitor, GPS and 7-day battery.",
  },
  {
    name: "Echo Bluetooth Speaker",
    category: "electronics",
    priceCents: 249900,
    stock: 60,
    description: "Waterproof portable speaker with deep bass and 12-hour playback.",
  },
  // books
  {
    name: "Designing Distributed Systems",
    category: "books",
    priceCents: 89900,
    stock: 50,
    description: "Patterns and paradigms for scalable, reliable services and microservices.",
  },
  {
    name: "The Security Mindset",
    category: "books",
    priceCents: 69900,
    stock: 45,
    description: "A practical introduction to thinking like an attacker to build safer software.",
  },
  {
    name: "TypeScript in Practice",
    category: "books",
    priceCents: 79900,
    stock: 35,
    description: "Hands-on guide to writing type-safe Node.js and React applications.",
  },
  {
    name: "Databases Demystified",
    category: "books",
    priceCents: 59900,
    stock: 40,
    description: "SQL vs NoSQL, indexes, transactions and when to use which database.",
  },
  // fashion
  {
    name: "Classic Cotton T-Shirt",
    category: "fashion",
    priceCents: 59900,
    stock: 200,
    description: "Soft 100% cotton crew-neck t-shirt, available in multiple colours.",
  },
  {
    name: "Trailblazer Running Shoes",
    category: "fashion",
    priceCents: 449900,
    stock: 70,
    description: "Breathable mesh running shoes with cushioned sole for long runs.",
  },
  {
    name: "Urban Denim Jacket",
    category: "fashion",
    priceCents: 299900,
    stock: 40,
    description: "Classic denim jacket with a modern slim fit.",
  },
  {
    name: "Canvas Everyday Backpack",
    category: "fashion",
    priceCents: 199900,
    stock: 90,
    description: "Water-resistant canvas backpack with padded 15-inch laptop sleeve.",
  },
  // home
  {
    name: "Brewmaster Coffee Maker",
    category: "home",
    priceCents: 899900,
    stock: 20,
    description: "Programmable drip coffee maker with thermal carafe, brews 10 cups.",
  },
  {
    name: "Lumen Desk Lamp",
    category: "home",
    priceCents: 149900,
    stock: 55,
    description: "LED desk lamp with adjustable colour temperature and USB charging port.",
  },
  {
    name: "Cloud Memory Foam Pillow",
    category: "home",
    priceCents: 129900,
    stock: 65,
    description: "Ergonomic memory foam pillow for neck support and better sleep.",
  },
  {
    name: "Chef's Knife 8 inch",
    category: "home",
    priceCents: 249900,
    stock: 30,
    description: "High-carbon stainless steel chef's knife, perfectly balanced.",
  },
  // sports
  {
    name: "Grip Yoga Mat",
    category: "sports",
    priceCents: 179900,
    stock: 75,
    description: "Non-slip 6 mm yoga mat with carrying strap.",
  },
  {
    name: "Adjustable Dumbbell Set",
    category: "sports",
    priceCents: 1199900,
    stock: 12,
    description: "Space-saving adjustable dumbbells from 2.5 to 24 kg each.",
  },
  {
    name: "Pro Football Size 5",
    category: "sports",
    priceCents: 99900,
    stock: 100,
    description: "Match-quality football with durable stitched panels.",
  },
  {
    name: "Insulated Steel Bottle",
    category: "sports",
    priceCents: 79900,
    stock: 150,
    description: "Keeps drinks cold for 24 hours or hot for 12 hours. 750 ml.",
  },
];

async function main(): Promise<void> {
  await connectMongo();

  if (process.argv.includes("--reset")) {
    const { deletedCount } = await Product.deleteMany({});
    console.log(`reset: deleted ${deletedCount} products`);
  }

  // bulkWrite sends all upserts in ONE round trip instead of 22 separate requests.
  const result = await Product.bulkWrite(
    products.map((product) => ({
      updateOne: {
        filter: { name: product.name },
        update: {
          $set: {
            ...product,
            imageUrl: img(product.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")),
            isActive: true,
          },
        },
        upsert: true,
      },
    })),
  );
  console.log(`seeded products: ${result.upsertedCount} inserted, ${result.modifiedCount} updated`);

  await Product.createIndexes();
  await productCache.invalidate(); // drop cached lists so the new data shows up immediately
}

main()
  .catch((err: unknown) => {
    console.error("seed failed:", err);
    process.exitCode = 1;
  })
  .finally(() => Promise.allSettled([mongoose.disconnect(), redis.quit()]));
