/**
 * Gateway logger - created by the shared factory, so every service logs the same way.
 * (config is imported first so the .env file is loaded before LOG_LEVEL is read.)
 */

import { createLogger } from "@shopsphere/shared";
import "./config";

export const logger = createLogger("gateway");
