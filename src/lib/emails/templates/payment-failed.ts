import { formatNaira } from "@/lib/money";
import { type Built, first, longDay } from "./shared";

/**
 * A charge for the subscription didn't go through: the first try, or a retry. Says what happens
 * next (the next try, or the day it turns read-only) and gives the way to pay now.
 */
export function paymentFailed(p: {
  name: string;
  amountKobo: number;
  reason: string;
  /** The day of the next try; null when the tries are over. */
  nextTry: string | null;
  /** The day Fowlex turns read-only, once the tries are over. */
  readOnlyOn: string | null;
  link: string;
}): Built {
  const why = p.reason ? ` (${p.reason.replace(/\.$/, "")})` : "";
  const next = p.nextTry
    ? `We'll try your card again on **${longDay(p.nextTry)}**. You can pay now instead, by card or transfer, and nothing changes.`
    : p.readOnlyOn
      ? `That was the last try. Pay by **${longDay(p.readOnlyOn)}**, by card or transfer, to keep everything running. After that Fowlex turns read-only until it's paid: everything you recorded stays.`
      : "That was the last try. Pay by card or transfer to keep everything running.";
  return {
    subject: p.nextTry ? "Your Fowlex payment didn't go through" : "Your Fowlex subscription is overdue",
    preheader: p.nextTry
      ? `We'll try again on ${longDay(p.nextTry)}, or pay now.`
      : `Pay ${formatNaira(p.amountKobo)} to keep everything running.`,
    title: p.nextTry ? "Your payment didn't go through" : "Your subscription is overdue",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `We couldn't take **${formatNaira(p.amountKobo)}** for your Fowlex subscription${why}. ${next}`,
      },
      { kind: "button", label: "Pay now", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
