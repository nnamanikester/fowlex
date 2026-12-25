import { formatMoney } from "@/lib/money";
import { type Built, first } from "./shared";

const OUTCOME: Record<string, { title: string; text: string }> = {
  success: { title: "Withdrawal sent", text: "reached the bank" },
  failed: { title: "Withdrawal didn't go through", text: "didn't go through; the money is back in the wallet" },
  reversed: { title: "Withdrawal came back", text: "was returned by the bank; the money is back in the wallet" },
  rejected: { title: "Withdrawal stopped", text: "was stopped; the money is back in the wallet" },
  expired: {
    title: "Withdrawal not approved in time",
    text: "wasn't approved by another owner within 24 hours; the money is back in the wallet",
  },
  cancelled: { title: "Withdrawal cancelled", text: "was cancelled; the money is back in the wallet" },
};

/** Where a withdrawal ended up. */
export function withdrawalOutcome(p: {
  name: string;
  amount: number;
  currency: string;
  account: string;
  status: string;
  reason: string;
  link: string;
}): Built {
  const o = OUTCOME[p.status] ?? OUTCOME.cancelled;
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `${o.title}: ${money}`,
    preheader: `The withdrawal to ${p.account} ${o.text}.`,
    title: o.title,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `The withdrawal of **${money}** to ${p.account} ${o.text}.` },
      ...(p.reason ? [{ kind: "note", tone: "info", title: "Why", text: p.reason } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: every withdrawal is told to every owner.",
  };
}
