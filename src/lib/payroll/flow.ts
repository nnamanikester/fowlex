// Safe for the browser: the order and the words of the pay flows (docs/flows.md, Phase 15.7).
import { naira } from "@/lib/flows/words";
import { monthName } from "@/lib/people/advance-rules";
import type { Adjustment, PayLine } from "./rules";

export type PayRunStep = "usual" | "who" | "confirm" | "send";
export type ChangeStep = "what" | "bonus" | "deduction" | "confirm";
/** What's different for one person this month. */
export type Change = "bonus" | "deduction" | "skip" | "pay" | "reset";

type Line = Pick<
  PayLine,
  | "name"
  | "grossKobo"
  | "bonusKobo"
  | "deductionKobo"
  | "deductionNote"
  | "advanceKobo"
  | "netKobo"
  | "excluded"
  | "hasBank"
>;

/** The month's name alone: "December". */
export const monthOnly = (period: string) => monthName(period).split(" ")[0];

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/**
 * The pay run's questions: "Pay everyone as usual?", then whose pay is different (only on No), the
 * sentence to approve, and sending it through Paystack when that can be done here. Until "as
 * usual?" is answered the path isn't settled, so no total is promised.
 */
export function payRunOrder(a: { usual: boolean | null; approved: boolean; sends: boolean }): {
  order: PayRunStep[];
  settled: boolean;
} {
  // Approved already: only the sending is left.
  if (a.approved) return { order: ["send"], settled: true };
  const send: PayRunStep[] = a.sends ? ["send"] : [];
  if (a.usual === null) return { order: ["usual"], settled: false };
  return { order: ["usual", ...(a.usual ? [] : (["who"] as const)), "confirm", ...send], settled: true };
}

/** One person's change: what's different, how much (a bonus or a deduction), then the sentence. */
export function changeOrder(what: Change | null): { order: ChangeStep[]; settled: boolean } {
  if (!what) return { order: ["what"], settled: false };
  if (what === "bonus" || what === "deduction") return { order: ["what", what, "confirm"], settled: true };
  return { order: ["what", "confirm"], settled: true };
}

/** What a change does to a line's adjustment. */
export function adjusted(line: Line, what: Change, amountKobo: number, note: string): Adjustment {
  const now: Adjustment = {
    bonusKobo: line.bonusKobo,
    deductionKobo: line.deductionKobo,
    deductionNote: line.deductionNote,
    excluded: line.excluded,
  };
  switch (what) {
    case "bonus":
      return { ...now, bonusKobo: amountKobo, excluded: false };
    case "deduction":
      return { ...now, deductionKobo: amountKobo, deductionNote: note.trim(), excluded: false };
    case "skip":
      return { ...now, excluded: true };
    case "pay":
      return { ...now, excluded: false };
    case "reset":
      return { bonusKobo: 0, deductionKobo: 0, deductionNote: "", excluded: false };
  }
}

/**
 * What's left to pay with an adjustment, before the server works it out again: the advance taken
 * back now, never below nothing. (A bigger bonus can let more of an advance come back; the list
 * shows the server's figure once it's saved.)
 */
export function netWith(line: Line, a: Adjustment) {
  if (a.excluded) return 0;
  return Math.max(0, line.grossKobo + a.bonusKobo - a.deductionKobo - line.advanceKobo);
}

/**
 * "Broken feeder" said mid-sentence: "broken feeder". A word in capitals stays as it is
 * ("NEPA bill", "PHCN"): only a capital followed by a small letter is lowered.
 */
export const lowerFirst = (words: string) => words.replace(/^[A-Z](?![A-Z])/, (c) => c.toLowerCase());

/** The sentence one person's change ends on. */
export function changeSentence(line: Line, what: Change, a: Adjustment, period: string) {
  const month = monthOnly(period);
  const left = `${naira(netWith(line, a))} to pay for ${month}`;
  switch (what) {
    case "bonus":
      return `${line.name} gets a ${naira(a.bonusKobo)} bonus: ${left}.`;
    case "deduction":
      return `${naira(a.deductionKobo)} comes off ${line.name}'s pay for ${lowerFirst(a.deductionNote.trim()) || "a deduction"}: ${left}.`;
    case "skip":
      return `${line.name} isn't paid for ${month}.`;
    case "pay":
      return `${line.name} is paid for ${month} after all: ${left}.`;
    case "reset":
      return `${line.name}'s pay goes back to as worked out: ${left}.`;
  }
}

/** "+ ₦5,000 bonus · − ₦10,000 advance": what changed a line, said short. */
export const lineExtras = (l: Line) =>
  [
    l.bonusKobo > 0 && `+ ${naira(l.bonusKobo)} bonus`,
    l.advanceKobo > 0 && `− ${naira(l.advanceKobo)} advance`,
    l.deductionKobo > 0 && `− ${naira(l.deductionKobo)} ${lowerFirst(l.deductionNote)}`,
  ]
    .filter(Boolean)
    .join(" · ");

/** Who's paid this month (some pay, not left out). */
export const paidLines = <L extends Line>(lines: L[]) => lines.filter((l) => !l.excluded && l.netKobo > 0);

/** Who'd get a Paystack transfer once it's approved: paid this month, with a bank account. */
export const sendableLines = <L extends Line>(lines: L[]) => paidLines(lines).filter((l) => l.hasBank);

/**
 * The sentence the pay run is approved on: "Approve December's pay: ₦320,000 to 5 people." With
 * who gets it in cash (no bank account), and the advances taken back, when there are any.
 */
export function payRunSentence(lines: Line[], period: string) {
  const paid = paidLines(lines);
  const total = paid.reduce((n, l) => n + l.netKobo, 0);
  const cash = paid.filter((l) => !l.hasBank).map((l) => l.name);
  const advances = lines.filter((l) => !l.excluded).reduce((n, l) => n + l.advanceKobo, 0);
  return [
    `Approve ${monthOnly(period)}'s pay: ${naira(total)} to ${people(paid.length)}.`,
    advances > 0 && `${naira(advances)} of advances taken back.`,
    cash.length > 0 && `${listWords(cash)} ${cash.length === 1 ? "is" : "are"} paid in cash: no bank account.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** "Ade, Bola and Musa". */
export function listWords(names: string[]) {
  if (names.length <= 1) return names.join("");
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** What sending said, in one line: "3 payments sent. 1 waiting for the OTP." */
export function sentWords(results: { status: string }[]) {
  const sent = results.filter((r) => r.status === "sent").length;
  const otp = results.filter((r) => r.status === "otp").length;
  return (
    [
      sent > 0 && `${sent === 1 ? "1 payment" : `${sent} payments`} sent.`,
      otp > 0 && `${otp} waiting for the OTP: tap each to enter it.`,
    ]
      .filter(Boolean)
      .join(" ") || "Nothing was sent."
  );
}
