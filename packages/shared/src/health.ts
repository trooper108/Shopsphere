/**
 * HEALTH CHECKS - shared by every service.
 *
 * Platforms (Docker, Kubernetes, Render) ask two different questions:
 *
 *   LIVENESS  GET /health/live   "Is the process alive at all?"
 *             If NOT -> restart the container. Must NOT check dependencies:
 *             a database outage would otherwise make the platform restart every
 *             service in a loop, which fixes nothing.
 *
 *   READINESS GET /health/ready  "Can you serve traffic right now?"
 *             Checks dependencies. If NOT ready -> stop sending requests here
 *             (but don't restart). /health is an alias for this one.
 *
 * Each dependency check is either CRITICAL (service can't work without it ->
 * 503 "down") or NON-CRITICAL (works, just slower/limited -> 200 "degraded").
 */

import type { Request, Response } from "express";

/** Resolves if the dependency is healthy, rejects/throws if not. */
export type HealthCheck = () => Promise<unknown>;

export interface HealthCheckDefinition {
  check: HealthCheck;
  critical: boolean;
}

interface CheckResult {
  status: "up" | "down";
  latencyMs: number;
  error?: string;
}

/** Anything with a .get(path, handler) method: an Express app or Router. */
interface Routable {
  get(path: string, handler: (req: Request, res: Response) => unknown): unknown;
}

const CHECK_TIMEOUT_MS = 2_000;
const startedAt = Date.now();

/** Runs one check with a timeout, so a HUNG dependency can't hang the health endpoint. */
async function runCheck(check: HealthCheck): Promise<CheckResult> {
  const start = Date.now();
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), CHECK_TIMEOUT_MS);
      }),
    ]);
    return { status: "up", latencyMs: Date.now() - start };
  } catch (err) {
    return { status: "down", latencyMs: Date.now() - start, error: (err as Error).message };
  } finally {
    clearTimeout(timer);
  }
}

export function registerHealthChecks(
  app: Routable,
  service: string,
  checks: Record<string, HealthCheckDefinition>,
): void {
  const uptimeSeconds = () => Math.round((Date.now() - startedAt) / 1000);

  app.get("/health/live", (_req, res) => {
    res.json({ service, status: "ok", uptimeSeconds: uptimeSeconds() });
  });

  const ready = async (_req: Request, res: Response) => {
    const names = Object.keys(checks);
    // Run all checks IN PARALLEL: total time = slowest check, not the sum.
    const results = await Promise.all(names.map((name) => runCheck(checks[name]!.check)));

    const report: Record<string, CheckResult> = {};
    let criticalDown = false;
    let anyDown = false;
    names.forEach((name, i) => {
      const result = results[i]!;
      // Don't leak internal error details (hostnames, ports) in a PUBLIC endpoint.
      report[name] = { status: result.status, latencyMs: result.latencyMs };
      if (result.status === "down") {
        anyDown = true;
        if (checks[name]!.critical) criticalDown = true;
      }
    });

    const status = criticalDown ? "down" : anyDown ? "degraded" : "ok";
    res.status(criticalDown ? 503 : 200).json({
      service,
      status,
      uptimeSeconds: uptimeSeconds(),
      checks: report,
    });
  };

  app.get("/health/ready", ready);
  app.get("/health", ready);
}
