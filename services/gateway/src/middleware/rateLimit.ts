/**
 * RATE LIMITING with Redis - "fixed window counter" algorithm
 *
 * Goal: each client may make at most `max` requests per `windowSeconds`.
 * Protects us from abuse, scrapers, brute-force login attempts and accidental
 * request loops in a buggy frontend.
 *
 * HOW THE FIXED WINDOW WORKS (example: 100 requests / 60 s):
 *   key = "ratelimit:api:ip:1.2.3.4"
 *   1st request -> INCR key => 1, and set the key to EXPIRE in 60 s
 *   2nd request -> INCR key => 2
 *   ...
 *   101st       -> INCR key => 101 > 100 => reply 429 Too Many Requests
 *   after 60 s  -> Redis deletes the key automatically => counting starts again
 *
 * Trade-off (good interview point): a client can send 100 requests at 0:59 and
 * 100 more at 1:00 = 200 in two seconds. "Sliding window" or "token bucket"
 * algorithms smooth this out, at the cost of more complexity.
 */

import type { NextFunction, Request, RequestHandler, Response } from "express";
import { redis } from "../redis";
import { logger } from "../logger";

interface RateLimitOptions {
  /** Name used in the Redis key, so different limiters don't share counters. */
  name: string;
  windowSeconds: number;
  max: number;
}

export function rateLimit({ name, windowSeconds, max }: RateLimitOptions): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    // WHO is the client? Logged-in users are counted by user id (fair even when
    // many users share one office IP); anonymous clients are counted by IP.
    const identity = req.user ? `user:${req.user.id}` : `ip:${req.ip ?? "unknown"}`;
    const key = `ratelimit:${name}:${identity}`;

    let count: number;
    let ttl: number;
    try {
      // MULTI/EXEC = a TRANSACTION: Redis runs the three commands back-to-back,
      // with no other client's command in between (atomic). Without it, two requests
      // could race and the key might never get an expiry -> a client blocked forever.
      const results = await redis
        .multi()
        .incr(key) //                         count this request
        .expire(key, windowSeconds, "NX") //  set expiry ONLY if the key has none yet
        .ttl(key) //                          seconds until the window resets
        .exec();

      count = Number(results?.[0]?.[1]);
      ttl = Number(results?.[2]?.[1]);
    } catch (err) {
      // FAIL-OPEN: if Redis is down we let the request through instead of taking
      // the whole shop offline. The opposite, FAIL-CLOSED (reject everything), is
      // safer for very sensitive endpoints - it's a deliberate security/availability
      // trade-off you should be able to explain in an interview.
      logger.warn({ err: (err as Error).message, limiter: name }, "rate limiter unavailable");
      next();
      return;
    }

    const remaining = Math.max(0, max - count);
    const resetSeconds = ttl > 0 ? ttl : windowSeconds;

    // Standard headers (IETF draft "RateLimit header fields") so clients can
    // slow themselves down before hitting the limit.
    res.setHeader("RateLimit-Limit", max);
    res.setHeader("RateLimit-Remaining", remaining);
    res.setHeader("RateLimit-Reset", resetSeconds);

    if (count > max) {
      res.setHeader("Retry-After", resetSeconds);
      res.status(429).json({
        error: {
          code: "RATE_LIMITED",
          message: `Too many requests. Try again in ${resetSeconds} seconds.`,
        },
      });
      return;
    }

    next();
  };
}
