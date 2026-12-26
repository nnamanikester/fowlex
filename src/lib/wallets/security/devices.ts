import "server-only";

import { createHash } from "node:crypto";

// ——— Devices ———

/** Where a request came from: a hash of the browser (the device), and the address, kept for the record. */
export type Device = { fingerprint: string; ip: string; userAgent: string };

export function deviceOf(request: Request): Device {
  const userAgent = (request.headers.get("user-agent") ?? "").slice(0, 300);
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "";
  return {
    fingerprint: createHash("sha256").update(`device:${userAgent}`).digest("hex").slice(0, 32),
    ip: ip.slice(0, 64),
    userAgent,
  };
}
