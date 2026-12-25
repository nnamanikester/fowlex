import { formatMoney } from "@/lib/money";
import { type Built, first } from "./shared";

/** What a withdrawal is waiting for, in words. */
const NEXT: Record<string, string> = {
  approval: "It waits for another owner to approve it, for 24 hours.",
  review: "Fowlex checks it first, usually within a working day.",
  pending: "It's on its way to the bank.",
};

/** A withdrawal was asked for: every owner hears of it. */
export function withdrawalAsked(p: {
  name: string;
  by: string;
  amount: number;
  currency: string;
  account: string;
  status: string;
  link: string;
}): Built {
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `Withdrawal of ${money} by ${p.by}`,
    preheader: `To ${p.account}. ${NEXT[p.status] ?? ""}`.trim(),
    title: "Money is leaving the wallet",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      { kind: "text", text: `**${p.by}** asked to withdraw **${money}** from the wallet to ${p.account}.` },
      ...(NEXT[p.status] ? [{ kind: "text", text: NEXT[p.status] } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
      {
        kind: "note",
        tone: "warning",
        text: "Not expected? Tell Fowlex at once (reply to this email), and change your password.",
      },
    ],
    reason: "You get this as an owner: every withdrawal is told to every owner.",
  };
}
