import { formatMoney } from "@/lib/money";
import { type Built, first } from "./shared";

/** Fowlex added money to the business's wallet, from its own (wallet.fund): every owner hears of it. */
export function walletFunded(p: {
  name: string;
  business: string;
  amount: number;
  currency: string;
  /** Fowlex's word to the owners, when staff gave one (never the audit log's reason). */
  message?: string;
  link: string;
}): Built {
  const money = formatMoney(p.amount, p.currency);
  return {
    subject: `Fowlex added ${money} to your wallet`,
    preheader: `${money} is in ${p.business}'s wallet now, to spend or withdraw.`,
    title: "Money added to your wallet",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `Fowlex has added **${money}** to ${p.business}'s wallet. It's yours, like any other money there: spend it from the wallet, or withdraw it to your bank.`,
      },
      ...(p.message ? [{ kind: "note", tone: "info", title: "From Fowlex", text: p.message } as const] : []),
      { kind: "button", label: "See the wallet", href: p.link },
    ],
    reason: "You get this as an owner: every change to the wallet is told to every owner.",
  };
}
