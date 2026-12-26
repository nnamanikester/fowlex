/** Eggs are counted out in trays (crates) of 30. */
export const TRAY = 30;
export const EGG_SIZES = ["small", "medium", "large", "jumbo"] as const;
export type EggSize = (typeof EGG_SIZES)[number];
export const EGG_SIZE_LABELS: Record<EggSize, string> = {
  small: "Small",
  medium: "Medium",
  large: "Large",
  jumbo: "Jumbo",
};
/** A day's eggs, all in single eggs: collected (cracked ones too), cracked, and good ones graded by size. */
export type Eggs = { collected: number; cracked: number; sizes: Record<EggSize, number> | null };
/** "12 trays and 10 eggs", "1 tray", "25 eggs". */
export function trays(eggs: number) {
  const full = Math.floor(eggs / TRAY);
  const loose = eggs % TRAY;
  const t = full ? `${full.toLocaleString("en-NG")} tray${full === 1 ? "" : "s"}` : "";
  const e = loose ? `${loose} egg${loose === 1 ? "" : "s"}` : "";
  return t && e ? `${t} and ${e}` : t || e || "0 eggs";
}
