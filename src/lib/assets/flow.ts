// Safe for the browser: the order and the words of the equipment flows (docs/flows.md, 15.6).
import { ASSET_KIND_LABELS, type AssetKind, DEFAULT_LIFE } from "./rules";
import { addDays } from "@/lib/dates";
import { dayWords, naira } from "@/lib/flows/words";

/** "today", "yesterday", "on 20 Dec". */
const onDay = (day: string, today: string) =>
  day === today ? "today" : day === addDays(today, -1) ? "yesterday" : `on ${dayWords(day, today)}`;

/** "2 years", "18 months", "1 year". */
export const lifeWords = (months: number) =>
  months % 12 === 0 ? `${months / 12} year${months === 12 ? "" : "s"}` : `${months} months`;

/** The lives to choose from: the kind's usual one first, then the common ones, shortest first. */
export function lifeChoices(kind: AssetKind) {
  const usual = DEFAULT_LIFE[kind];
  return [usual, ...[12, 24, 36, 60, 120].filter((m) => m !== usual)];
}

/** What it costs the farm each month, as the asset's own depreciation counts it. */
export const monthlyOf = (costKobo: number, salvageKobo: number, months: number) =>
  months > 0 ? Math.floor(Math.max(0, costKobo - salvageKobo) / months) : 0;

/** "a generator", "drinkers", "an incubator": a kind as said in a sentence. */
export function kindWords(kind: AssetKind) {
  const label = ASSET_KIND_LABELS[kind].toLowerCase();
  if (["drinkers", "feeders", "cages"].includes(kind)) return label;
  if (kind === "brooders") return "brooders and heaters";
  if (kind === "building") return "building work";
  if (kind === "other") return "equipment";
  return `${/^[aeiou]/.test(label) ? "an" : "a"} ${label}`;
}

/** Its name, unless it's just the kind's ("Generator" for a generator says nothing new). */
const named = (name: string, kind: AssetKind) =>
  name.trim() && name.trim().toLowerCase() !== ASSET_KIND_LABELS[kind].toLowerCase() ? ` (${name.trim()})` : "";

export type EquipmentStep = "kind" | "name" | "cost" | "life" | "supplier" | "paid" | "day" | "confirm";

/** The questions for equipment bought: a name only for "other", a supplier only with some saved. */
export function equipmentOrder(a: { kind: AssetKind | null; suppliers: boolean }): {
  order: EquipmentStep[];
  settled: boolean;
} {
  if (!a.kind) return { order: ["kind"], settled: false };
  return {
    order: [
      "kind",
      ...(a.kind === "other" ? (["name"] as const) : []),
      "cost",
      "life",
      ...(a.suppliers ? (["supplier"] as const) : []),
      "paid",
      "day",
      "confirm",
    ],
    settled: true,
  };
}

/**
 * Equipment bought, in one sentence: "Bought a generator (Perkins 20 kVA) from Mama Ngozi for
 * ₦600,000 today, paid in cash. It costs the farm ₦25,000 a month for 2 years."
 */
export function equipmentSentence(
  a: {
    kind: AssetKind;
    name: string;
    costKobo: number;
    salvageKobo: number;
    months: number;
    from: string;
    paid: string;
    date: string;
  },
  today: string,
) {
  const from = a.from.trim() ? ` from ${a.from.trim()}` : "";
  const monthly = monthlyOf(a.costKobo, a.salvageKobo, a.months);
  return `Bought ${kindWords(a.kind)}${named(a.name, a.kind)}${from} for ${naira(a.costKobo)} ${onDay(a.date, today)}, ${a.paid}. It costs the farm ${naira(monthly)} a month for ${lifeWords(a.months)}.`;
}

export type DisposeStep = "what" | "price" | "day" | "confirm";

export const disposeOrder = (status: "sold" | "scrapped" | null): { order: DisposeStep[]; settled: boolean } =>
  !status
    ? { order: ["what"], settled: false }
    : { order: status === "sold" ? ["what", "price", "day", "confirm"] : ["what", "day", "confirm"], settled: true };

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** "Sold the generator for ₦150,000 today. It stops costing the farm after December." */
export function disposeSentence(
  a: { name: string; status: "sold" | "scrapped"; proceedsKobo: number; date: string },
  today: string,
) {
  const month = MONTHS[Number(a.date.slice(5, 7)) - 1];
  const did = a.status === "sold" ? `Sold ${a.name} for ${naira(a.proceedsKobo)}` : `${a.name} scrapped`;
  return `${did} ${onDay(a.date, today)}. It stops costing the farm after ${month}.`;
}
