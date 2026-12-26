// Safe for the browser: the order and the words of the store's guided flows (docs/flows.md, 15.6).
import { type Category, CATEGORY_LABELS, type ItemInput, quantity, type Unit, unitsOf } from "./rules";
import { addDays } from "@/lib/dates";
import { dayWords, naira } from "@/lib/flows/words";
import { bagWords } from "@/lib/logs/rules";

/** A code as one word on the screen: "B‑2026‑05" never breaks at its hyphens. */
export const nb = (code: string) => code.replace(/-/g, "‑");

/** "today", "yesterday", "on 20 Dec". */
export const onDay = (day: string, today: string) =>
  day === today ? "today" : day === addDays(today, -1) ? "yesterday" : `on ${dayWords(day, today)}`;

/** How much of an item, as people say it: bags to the quarter ("about 2¾ bags"), else "6 sachets". */
export const amountWords = (n: number, unit: string) =>
  unit !== "bag" ? quantity(n, unit as Unit) : Math.abs(n - 1) < 1e-9 ? "1 bag" : bagWords(n, "no bags");

/** Exactly one, for "it" or "they". */
const isOne = (n: number) => Math.abs(n - 1) < 1e-9;

/*
 * Adding an item: its name, what kind it is (the unit follows), done. The kinds offered are what a
 * farm buys and keeps; eggs and chicks come into the store by themselves, from the logs and hatches.
 */
export const ADD_KINDS: readonly Category[] = [
  "feed",
  "medication",
  "vaccine",
  "litter",
  "fuel",
  "disinfectant",
  "packaging",
  "equipment",
  "other",
];

/** What each kind is, said under it. */
export const KIND_DETAIL: Partial<Record<Category, string>> = {
  feed: "Starter, grower, finisher, layer mash",
  medication: "Antibiotics, vitamins, dewormers",
  vaccine: "Gumboro, Lasota, fowl pox",
  litter: "Wood shavings, sawdust, rice husk",
  fuel: "Charcoal, diesel, kerosene",
  disinfectant: "For the houses, the footbath and drinkers",
  packaging: "Crates, egg trays, nylon bags",
  equipment: "Drinkers, feeders, bulbs: used up within a year",
  other: "Anything else the store keeps",
};

/** Words in a name that say what kind of thing it is. Checked in order: "layer feed" is feed, not packaging. */
const KIND_WORDS: [Category, RegExp][] = [
  ["vaccine", /vaccin|gumboro|lasota|la sota|newcastle|\bibd\b|\bnd\b|fowl ?pox|marek|ibv|bronchitis/i],
  ["feed", /feed|starter|grower|finisher|mash|concentrate|maize|corn|soya|offal|pellet|crumble|premix/i],
  [
    "medication",
    /drug|medic|antibiotic|vitamin|amprol|coccid|tylo|oxytet|doxy|enro|dewormer|wormer|piperazine|glucose|stress|electrolyte|tablet|powder/i,
  ],
  ["litter", /shaving|sawdust|saw dust|litter|husk|straw/i],
  ["disinfectant", /disinfect|izal|dettol|virkon|bleach|jik|formalin|iodine|kill ?germ|morigad/i],
  ["fuel", /charcoal|diesel|petrol|kerosene|\bgas\b|firewood|fuel/i],
  ["packaging", /crate|egg tray|carton|nylon|packag|sack/i],
  ["equipment", /drinker|feeder|bulb|bucket|thermometer|syringe|lamp|heater/i],
];

/** The kind a name says it is ("Starter feed" is feed), or null when it doesn't say. */
export function kindOf(name: string): Category | null {
  return KIND_WORDS.find(([, words]) => words.test(name))?.[0] ?? null;
}

/** Fuel bought by the litre; the rest (charcoal, firewood) comes in bags. */
const LIQUID_FUEL = /diesel|petrol|kerosene|\bgas\b|fuel/i;

/**
 * How a kind is counted, so the unit follows the kind: feed, litter and charcoal in bags (the counts
 * are in bags), drugs in sachets, vaccines in vials, liquids by the litre, the rest in pieces.
 */
export function unitFor(kind: Category, name = ""): Pick<ItemInput, "unit" | "unitKg"> {
  switch (kind) {
    case "feed":
      return { unit: "bag", unitKg: 25 };
    case "litter":
      return { unit: "bag", unitKg: null };
    case "fuel":
      return { unit: LIQUID_FUEL.test(name) && !/charcoal|wood/i.test(name) ? "litre" : "bag", unitKg: null };
    case "medication":
      return { unit: "sachet", unitKg: null };
    case "vaccine":
      return { unit: "vial", unitKg: null };
    case "disinfectant":
      return { unit: "litre", unitKg: null };
    case "eggs":
      return { unit: "tray", unitKg: null };
    case "chicks":
      return { unit: "bird", unitKg: null };
    default:
      return { unit: "piece", unitKg: null };
  }
}

/** "counted in 25 kg bags", "counted in vials". */
export const countedIn = ({ unit, unitKg }: Pick<ItemInput, "unit" | "unitKg">) =>
  `counted in ${unitKg && unit !== "kg" ? `${unitKg} kg ${unitsOf(unit)}` : unitsOf(unit)}`;

/** The add flow's sentence: "Starter feed goes in the store as feed, counted in 25 kg bags." */
export function addSentence(item: Pick<ItemInput, "name" | "category" | "unit" | "unitKg" | "reorderLevel">) {
  const kind = CATEGORY_LABELS[item.category].toLowerCase();
  const reorder =
    item.reorderLevel !== null && item.reorderLevel > 0
      ? ` Fowlex says when it's below ${amountWords(item.reorderLevel, item.unit)}.`
      : "";
  return `${item.name.trim()} goes in the store as ${kind}, ${countedIn(item)}.${reorder}`;
}

export type PaidHow = "cash" | "transfer" | "pos" | "later";
export const PAID_WORDS: Record<PaidHow, string> = {
  cash: "paid in cash",
  transfer: "paid by transfer",
  pos: "paid by POS",
  later: "still owed",
};

/*
 * Counting one item: how many are there (bags as full bags and how full the open one is). Less
 * than the store showed comes off stock; more asks where it came from: bought and never recorded (what it
 * all cost, and paid or owed, so it goes into spending) or miscounted before.
 */
export type CountStep = "count" | "extra" | "cost" | "paid" | "confirm";

/** The difference a count makes, rounded as the server rounds it. */
export const differenceOf = (counted: number, onHand: number) => Math.round((counted - onHand) * 1000) / 1000;

/**
 * The questions for a count so far, and whether the path is settled (no answer still to come adds
 * or skips a step), so progress promises a total only then.
 */
export function countOrder(a: { counted: boolean; difference: number; extra: "bought" | "miscounted" | null }): {
  order: CountStep[];
  settled: boolean;
} {
  if (!a.counted) return { order: ["count"], settled: false };
  if (a.difference <= 0) return { order: ["count", "confirm"], settled: true };
  if (!a.extra) return { order: ["count", "extra"], settled: false };
  return {
    order: a.extra === "bought" ? ["count", "extra", "cost", "paid", "confirm"] : ["count", "extra", "confirm"],
    settled: true,
  };
}

/** The count's sentence. */
export function countSentence(
  a: {
    name: string;
    unit: string;
    counted: number;
    difference: number;
    extra: "bought" | "miscounted" | null;
    costKobo: number | null;
    paid: PaidHow | null;
    date: string;
  },
  today: string,
) {
  const head =
    a.counted > 0
      ? `Counted ${amountWords(a.counted, a.unit)} of ${a.name} ${onDay(a.date, today)}`
      : `Found no ${a.name} in the store ${onDay(a.date, today)}`;
  const diff = amountWords(Math.abs(a.difference), a.unit);
  if (a.difference === 0) return `${head}, just what the store shows. Nothing changes.`;
  if (a.difference < 0) return `${head}: ${diff} fewer than the store showed, so they come off stock as used.`;
  if (a.extra === "bought")
    return `${head}: ${diff} more than the store showed, bought for ${naira(a.costKobo ?? 0)}, ${a.paid ? PAID_WORDS[a.paid] : ""}. It goes into spending.`;
  return `${head}: ${diff} more than the store showed, miscounted before. The stock is put right with no spending.`;
}

/** Opening stock's sentence: what's on the shelf when the item is first recorded, and what it cost. */
export function openingSentence(
  a: { name: string; unit: string; count: number; costKobo: number; paid: PaidHow | null; date: string },
  today: string,
) {
  const when = a.date === today ? "" : ` (bought ${onDay(a.date, today)})`;
  return `${amountWords(a.count, a.unit)} of ${a.name} on the shelf${when}, ${a.costKobo ? `bought for ${naira(a.costKobo)}` : "which cost nothing"}, ${a.paid ? PAID_WORDS[a.paid] : ""}. It goes into spending, so the books add up.`;
}

/** Using some: "Used 2 bags of Starter feed for B‑2026‑05 today." */
export function useSentence(
  a: { name: string; unit: string; count: number; batchCode: string | null; date: string },
  today: string,
) {
  const forWhat = a.batchCode ? ` for ${nb(a.batchCode)}` : " for the whole farm";
  return `Used ${amountWords(a.count, a.unit)} of ${a.name}${forWhat} ${onDay(a.date, today)}.`;
}

/** Moving some to another farm: it goes at what it cost, so it isn't spending or usage. */
export function moveSentence(
  a: { name: string; unit: string; count: number; farm: string; date: string; valueKobo: number | null },
  today: string,
) {
  const worth = a.valueKobo ? `, about ${naira(a.valueKobo)} of stock` : "";
  return `Move ${amountWords(a.count, a.unit)} of ${a.name} to ${a.farm} ${onDay(a.date, today)}${worth}. ${
    isOne(a.count) ? "It goes" : "They go"
  } at what ${isOne(a.count) ? "it" : "they"} cost; nothing is added to spending.`;
}

/*
 * Checking a store count someone sent: put the stock right, or throw it away. Each thing found
 * over what the store showed asks where it came from, and when bought, what it all cost and how it was
 * paid; whatever is missing comes off stock.
 */
export type ReviewStep = "decide" | `extra:${string}` | `cost:${string}` | `paid:${string}` | "confirm";
export type Extra = { extra: "bought" | "miscounted" | null; costKobo: number | null; paidBy: PaidHow | null };

export function reviewOrder(a: {
  decision: "apply" | "discard" | null;
  /** The items counted over what the store showed, in order. */
  gains: string[];
  extras: Record<string, Extra>;
}): { order: ReviewStep[]; settled: boolean } {
  if (!a.decision) return { order: ["decide"], settled: false };
  if (a.decision === "discard") return { order: ["decide", "confirm"], settled: true };
  const order: ReviewStep[] = ["decide"];
  for (const id of a.gains) {
    order.push(`extra:${id}`);
    const e = a.extras[id]?.extra;
    if (!e) return { order, settled: false };
    if (e === "bought") order.push(`cost:${id}`, `paid:${id}`);
  }
  return { order: [...order, "confirm"], settled: true };
}

export type ReviewLine = { itemId: string; name: string; unit: string; difference: number };

/** The review's sentence: each thing that differs, and where any extra came from. */
export function reviewSentence(a: {
  who: string;
  date: string;
  today: string;
  decision: "apply" | "discard";
  lines: ReviewLine[];
  extras: Record<string, Extra>;
  /** It already took what was short off stock (Phase 14): throwing it away puts that back. */
  taken?: boolean;
}) {
  const whose = `${a.who || "Someone"}'s count of ${dayWords(a.date, a.today)}`;
  if (a.decision === "discard")
    return a.taken
      ? `Throw away ${whose}. What it took off stock goes back.`
      : `Throw away ${whose}. Nothing in stock changes.`;
  const differ = a.lines.filter((l) => l.difference !== 0);
  if (!differ.length) return `${whose} matches what the store shows. Nothing in stock changes.`;
  const parts = differ.map((l) => {
    const by = amountWords(Math.abs(l.difference), l.unit);
    if (l.difference < 0) return `${l.name} down ${by}, used`;
    const e = a.extras[l.itemId];
    return e?.extra === "bought"
      ? `${l.name} up ${by}, bought for ${naira(e.costKobo ?? 0)}, ${e.paidBy ? PAID_WORDS[e.paidBy] : ""}`
      : `${l.name} up ${by}, miscounted before`;
  });
  return `Put the stock right from ${whose}: ${parts.join("; ")}.`;
}
