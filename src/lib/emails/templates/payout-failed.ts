import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function payoutFailed(p: {
  name: string;
  payee: string;
  amountKobo: number;
  number: string;
  reason: string;
  returned: boolean;
  link: string;
}): Built {
  return {
    subject: `Payment to ${p.payee} ${p.returned ? "came back" : "failed"}: ${formatNaira(p.amountKobo)}`,
    preheader: `${p.number} is owed again. Check the account and pay it again.`,
    title: p.returned ? "A payment came back" : "A payment didn't go through",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `The ${formatNaira(p.amountKobo)} transfer to **${p.payee}** for ${p.number} ${p.returned ? "was returned by their bank" : "didn't go through"}. The money is back in the Paystack balance, and ${p.number} is owed again.`,
      },
      ...(p.reason ? [{ kind: "note", tone: "danger", title: "What Paystack said", text: p.reason } as const] : []),
      { kind: "button", label: "Check and pay again", href: p.link },
    ],
    reason: "You get this as an owner: you send the farm's payments.",
  };
}
