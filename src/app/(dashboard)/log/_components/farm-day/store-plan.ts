import { quantity, type Unit } from "@/lib/inventory/rules";
import { type FarmDayFinished, type FarmDayInput } from "@/lib/logs/farm-day/rules";

/*
 * "Anything from the store today?" on the farm's day (20.5), pure: what finished and how much, and
 * what was bought from inside the log. Never asked per batch: what finished is shared across them.
 */

/** Something the store counts (feed, shavings, charcoal…), as the log offers it. */
export type StoreItem = { id: string; name: string; unit: string; category: string };

/** One thing that finished: which, and how many of its unit. */
export type FinAnswer = { itemId: string | null; name: string; unit: string; quantity: number };
export const NO_FIN: FinAnswer = { itemId: null, name: "", unit: "", quantity: 1 };

export type FinStep = `fin:${number}:${"which" | "how"}`;

/** The questions for each thing that finished, then "Anything else finished?". */
export const finSteps = (fins: FinAnswer[]): (FinStep | "fin-more")[] => [
  ...fins.flatMap((_, i) => [`fin:${i}:which`, `fin:${i}:how`] as FinStep[]),
  "fin-more",
];

/** Which thing and which of its questions a step is. */
export function finAt(step: string): { i: number; part: "which" | "how" } | null {
  const m = /^fin:(\d+):(which|how)$/.exec(step);
  return m ? { i: Number(m[1]), part: m[2] as "which" | "how" } : null;
}

/** What stops one thing's question going on. */
export function finProblem(step: string, fin: FinAnswer | undefined) {
  const at = finAt(step);
  if (!at || !fin) return undefined;
  if (at.part === "which" && !fin.itemId) return "Choose what finished.";
  if (at.part === "how" && !(fin.quantity > 0)) return `Say how much ${fin.name} finished.`;
  return undefined;
}

/** What finished, to send. */
export const finBody = (fins: FinAnswer[]): FarmDayFinished[] =>
  fins.filter((f) => f.itemId).map((f) => ({ itemId: f.itemId!, quantity: f.quantity }));

/**
 * An item's name as it reads mid-sentence: "Starter feed" is "starter feed", but a name that looks
 * like a brand or a proper name ("NAFCO feed", "Top Feeds Starter", "ND Lasota") is kept as it is.
 */
export function midSentence(name: string) {
  const words = name.trim().split(/\s+/);
  const brand = words.some((w) => /^[A-Z0-9]{2,}$/.test(w)) || words.slice(1).some((w) => /^[A-Z]/.test(w));
  return brand ? name.trim() : name.trim().charAt(0).toLowerCase() + name.trim().slice(1);
}

/** "2 bags of starter feed finished." "Bought more for the store." */
export function storeWords(fins: FinAnswer[], bought: string[]) {
  return [
    ...fins
      .filter((f) => f.itemId)
      .map((f) => `${quantity(f.quantity, (f.unit || "unit") as Unit)} of ${midSentence(f.name)} finished.`),
    ...bought.map((b) => `Bought ${b}.`),
  ];
}

/** A saved day's store answers, named from the store as it is now. */
export function finsFrom(day: Partial<Pick<FarmDayInput, "finished">>, items: StoreItem[]): FinAnswer[] {
  return (day.finished ?? []).map((f) => {
    const item = items.find((i) => i.id === f.itemId);
    return { itemId: f.itemId, name: item?.name ?? "Stock", unit: item?.unit ?? "", quantity: f.quantity };
  });
}
