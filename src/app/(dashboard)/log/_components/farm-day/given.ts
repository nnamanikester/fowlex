import { vaccineFor } from "@/lib/health/rules";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { type FarmDayInput, type FarmDayMedicine } from "@/lib/logs/farm-day/rules";
import { TRAY, trays } from "@/lib/logs/rules";

/*
 * What was given and collected on the farm's day (20.3, 20.4), pure: the medicine and vaccines
 * (which, the batches that got it, how much each) and each laying batch's eggs.
 */

/** A medicine or vaccine in the store, as the log offers it. */
export type MedItem = { id: string; name: string; unit: string; category: string; withdrawalDays?: number | null };
/** A programme dose due today for a batch (`dosesDue`). */
export type Due = { batchId: string; key: string; vaccine: string; disease: string };

/** One medicine given: from the store (`queued` while it's an item added on this phone, not sent yet). */
export type MedAnswer = {
  itemId: string | null;
  name: string;
  unit: string;
  batchIds: string[];
  quantity: number;
  queued?: string;
};
export const NO_MED: MedAnswer = { itemId: null, name: "", unit: "", batchIds: [], quantity: 1 };

/** A laying batch's eggs: full trays, loose eggs, and how many of them cracked. */
export type EggAnswer = { trays: number; pieces: number; cracked: number };
export const NO_EGGS: EggAnswer = { trays: 0, pieces: 0, cracked: 0 };
export const collectedOf = (e: EggAnswer) => e.trays * TRAY + e.pieces;

export type MedStep = `med:${number}:${"which" | "batches" | "dose"}`;

/** The questions for each medicine given, then "Anything else?". */
export const medSteps = (meds: MedAnswer[]): (MedStep | "med-more")[] => [
  ...meds.flatMap((_, i) => [`med:${i}:which`, `med:${i}:batches`, `med:${i}:dose`] as MedStep[]),
  "med-more",
];

/** Which medicine and which of its questions a step is. */
export function medAt(step: string): { i: number; part: "which" | "batches" | "dose" } | null {
  const m = /^med:(\d+):(which|batches|dose)$/.exec(step);
  return m ? { i: Number(m[1]), part: m[2] as "which" | "batches" | "dose" } : null;
}

const list = (words: string[]) =>
  words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** The batches due a dose that this item is for: ticked to start, with "due today". */
export const dueFor = (item: Pick<MedItem, "name" | "category">, due: Due[]) => [
  ...new Set(due.filter((d) => vaccineFor([item], d)).map((d) => d.batchId)),
];

/** Batches by code: a few named, many counted ("B-05 and B-06", "9 batches"). */
export const batchesWords = (codes: string[]) => (codes.length > 4 ? `${codes.length} batches` : list(codes));

/** What stops one medicine's question going on. */
export function medProblem(step: string, med: MedAnswer | undefined, batchIds: string[]) {
  const at = medAt(step);
  if (!at || !med) return undefined;
  if (at.part === "which" && !med.itemId) return "Choose what was given.";
  if (at.part === "batches" && !med.batchIds.some((id) => batchIds.includes(id)))
    return `Tick the batches that got ${med.name}.`;
  if (at.part === "dose" && !(med.quantity > 0)) return `Say how much ${med.name} each batch got.`;
  return undefined;
}

/** The medicine to send: each chosen one, to batches with birds; and what it waits for on this phone. */
export function medBody(meds: MedAnswer[], batchIds: string[]) {
  const chosen = meds.filter((m) => m.itemId);
  const medicine: FarmDayMedicine[] = chosen.map((m) => ({
    itemId: m.itemId!,
    batchIds: m.batchIds.filter((id) => batchIds.includes(id)),
    quantity: m.quantity,
  }));
  const after = chosen.flatMap((m, i) => (m.queued ? [{ requestId: m.queued, field: `medicine.${i}.itemId` }] : []));
  return { medicine, after };
}

/** "Gumboro vaccine to B-05 and B-06." "Amprolium to B-06, 2 sachets each." */
export function medWords(meds: MedAnswer[], codeOf: (id: string) => string | undefined) {
  return meds
    .filter((m) => m.itemId)
    .map((m) => {
      const codes = [...new Set(m.batchIds)].map(codeOf).filter((c): c is string => !!c);
      const each = m.quantity === 1 ? "" : `, ${quantity(m.quantity, (m.unit || "unit") as Unit)} each`;
      return `${m.name} to ${batchesWords(codes)}${each}.`;
    });
}

/** "42 trays and 10 eggs collected, 5 cracked." with one laying batch; "… from B-03" with more. */
export function eggWords(layers: { id: string; code: string }[], eggs: Record<string, EggAnswer>) {
  return layers.map((b) => {
    const e = eggs[b.id] ?? NO_EGGS;
    const from = layers.length > 1 ? ` from ${b.code}` : "";
    return `${trays(collectedOf(e))} collected${from}${e.cracked ? `, ${e.cracked.toLocaleString("en-NG")} cracked` : ""}.`;
  });
}

/** A saved day's medicine, to open it again (named from the store as it is now). */
export function medsFrom(day: Partial<Pick<FarmDayInput, "medicine">>, items: MedItem[]): MedAnswer[] {
  return (day.medicine ?? []).map((m) => {
    const item = items.find((i) => i.id === m.itemId);
    return {
      itemId: m.itemId,
      name: item?.name ?? "Medicine",
      unit: item?.unit ?? "",
      batchIds: m.batchIds,
      quantity: m.quantity,
    };
  });
}

/** A saved day's eggs, by batch. */
export function eggsFrom(day: Pick<FarmDayInput, "batches">): Record<string, EggAnswer> {
  return Object.fromEntries(
    day.batches
      .filter((b) => b.eggs)
      .map((b) => [
        b.batchId,
        { trays: Math.floor(b.eggs!.collected / TRAY), pieces: b.eggs!.collected % TRAY, cracked: b.eggs!.cracked },
      ]),
  );
}
