import { vi } from "vitest";

const DAY = 86_400_000;

/**
 * Starts the clock at the beginning of a fresh UTC day (the next one), still ticking. Rate limits
 * count in fixed windows that divide a day, so a test that counts tries can't straddle a window's
 * end and see its count reset part-way (a refusal it expects would then pass).
 */
export function startAtFreshWindow() {
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(Math.ceil(Date.now() / DAY) * DAY + 1_000);
}
