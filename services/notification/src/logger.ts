import { createLogger } from "@shopsphere/shared";
import "./config"; // make sure .env is loaded before LOG_LEVEL is read

export const logger = createLogger("notification");
