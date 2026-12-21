import "server-only";

import { connectDb } from "@/lib/db";

/** How long the database has to answer before Fowlex counts as down. */
export const PING_MS = 3000;

/**
 * Whether Fowlex can serve: the database answers a ping in time. Says nothing else (no versions,
 * hosts or counts), since anyone may ask.
 */
export async function healthy(timeoutMs = PING_MS): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });
  const ping = (async () => {
    const { connection } = await connectDb();
    await connection.db!.admin().ping();
    return true;
  })().catch(() => false);
  try {
    return await Promise.race([ping, late]);
  } finally {
    clearTimeout(timer);
  }
}

/** The uptime monitor's answer: 200 `{ ok: true }`, or 503 `{ ok: false }`; never cached. */
export async function healthResponse() {
  const ok = await healthy();
  return Response.json({ ok }, { status: ok ? 200 : 503, headers: { "Cache-Control": "no-store" } });
}
