/**
 * How a number moved against the period before (browser-safe): "+12%", up, down or flat. Null when
 * there's nothing before to compare with. Moves under half a per cent read as flat.
 */
export type Delta = { value: string; direction: "up" | "down" | "flat" };

export function delta(now: number, before: number | null | undefined): Delta | null {
  if (before === null || before === undefined || before === 0) return null;
  const pct = ((now - before) / Math.abs(before)) * 100;
  if (Math.abs(pct) < 0.5) return { value: "0%", direction: "flat" };
  const shown = Math.abs(pct) >= 10 ? Math.round(pct) : Math.round(pct * 10) / 10;
  return { value: `${shown > 0 ? "+" : ""}${shown}%`, direction: pct > 0 ? "up" : "down" };
}
