/**
 * MONGODB CONNECTION via Mongoose.
 *
 * WHY MONGODB FOR PRODUCTS (and Postgres for users/orders)? "Polyglot persistence":
 * pick the database that fits each service's data.
 *   - Products are DOCUMENTS: flexible attributes (a laptop has RAM, a T-shirt has
 *     sizes), read far more than written, rarely joined with other data.
 *   - Users/orders need strict structure, relations and multi-row TRANSACTIONS
 *     (Phase 5) - relational databases shine there.
 *
 * Mongoose adds SCHEMAS on top of MongoDB (Mongo itself doesn't enforce any),
 * plus validation, defaults and a nicer query API.
 */

import mongoose from "mongoose";
import { config } from "../config";
import { logger } from "../logger";

// Only allow querying by fields that exist in the schema. Unknown filter keys
// are dropped instead of being passed to MongoDB.
mongoose.set("strictQuery", true);

export async function connectMongo(): Promise<void> {
  mongoose.connection.on("disconnected", () => logger.warn("MongoDB disconnected"));
  mongoose.connection.on("reconnected", () => logger.info("MongoDB reconnected"));

  await mongoose.connect(config.mongoUrl, {
    serverSelectionTimeoutMS: 5_000, // fail fast at startup if Mongo is unreachable
    maxPoolSize: 10,
  });
  logger.info("connected to MongoDB");
}

/** 1 = connected (see mongoose.ConnectionStates). Used by the health check. */
export function isMongoConnected(): boolean {
  return mongoose.connection.readyState === 1;
}
