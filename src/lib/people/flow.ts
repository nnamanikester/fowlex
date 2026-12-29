// Safe for the browser: the order and the words of the people flows (docs/flows.md, Phase 15.7).
import { dayWords, naira } from "@/lib/flows/words";
import { type AdvancePayment, instalment, monthName, nextPeriod } from "./advance-rules";
import { PER, type PayType } from "./rules";

/** Adding someone: four questions, then the sentence. The rest is "More detail". */
export const ADD_STEPS = ["name", "job", "pay", "phone", "confirm"] as const;
export type AddStep = (typeof ADD_STEPS)[number];

/** Jobs people usually have on a farm, a tap each. */
export const USUAL_JOBS = ["Farm hand", "Supervisor", "Security", "Driver", "Cleaner"] as const;

/** An advance for someone known: four questions, then the sentence. */
export const ADVANCE_STEPS = ["amount", "how", "months", "from", "confirm"] as const;
export type AdvanceStep = (typeof ADVANCE_STEPS)[number];

/** Paid back over these many months, a tap each. */
export const SPREADS = [1, 2, 3, 6] as const;

/**
 * "Add Ade Bello as farm hand, on ₦60,000 a month. Phone 0803 123 4567." The job follows "as", so it
 * reads right for any job, usual or typed ("as security", not "a security").
 */
export function addSentence(a: { name: string; job: string; payType: PayType; rateKobo: number; phone: string }) {
  const job = a.job.trim();
  return [
    `Add ${a.name.trim()}${job ? ` as ${job.toLowerCase()},` : ""} on ${naira(a.rateKobo)} ${PER[a.payType]}.`,
    a.phone.trim() && `Phone ${a.phone.trim()}.`,
  ]
    .filter(Boolean)
    .join(" ");
}

/** The months an advance comes out of: "December's pay", or "December to February". */
export function spreadWords(firstPeriod: string, months: number) {
  let last = firstPeriod;
  for (let i = 1; i < months; i++) last = nextPeriod(last);
  const first = monthName(firstPeriod).split(" ")[0];
  return months === 1 ? `${first}'s pay` : `each month's pay, ${first} to ${monthName(last).split(" ")[0]}`;
}

/** "₦10,000 a month for 2 months", or "all at once". */
export function backWords(amountKobo: number, months: number) {
  return months === 1 ? "All at once" : `${naira(instalment(amountKobo, months))} a month`;
}

const HOW: Record<AdvancePayment, string> = {
  cash: "in cash",
  transfer: "by transfer",
  paystack: "through Paystack, from the wallet",
};

/**
 * "Ade Bello got ₦20,000 today, in cash. ₦10,000 comes out of each month's pay, December to
 * January." Sent through Paystack, it says it will be sent.
 */
export function advanceSentence(a: {
  name: string;
  amountKobo: number;
  paidBy: AdvancePayment;
  months: number;
  firstPeriod: string;
  date: string;
  today: string;
}) {
  const day = a.date === a.today ? "today" : `on ${dayWords(a.date, a.today)}`;
  const given =
    a.paidBy === "paystack"
      ? `Send ${a.name} ${naira(a.amountKobo)} ${HOW.paystack}.`
      : `${a.name} got ${naira(a.amountKobo)} ${day}, ${HOW[a.paidBy]}.`;
  const back =
    a.months === 1
      ? `All of it comes out of ${spreadWords(a.firstPeriod, 1)}.`
      : `${naira(instalment(a.amountKobo, a.months))} comes out of ${spreadWords(a.firstPeriod, a.months)}.`;
  return `${given} ${back}`;
}
