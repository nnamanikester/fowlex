import { formatNaira } from "@/lib/money";
import { type Built, first, longDay } from "./shared";

/** Fowlex's invoice and receipt for a subscription payment, the PDF attached. */
export function subscriptionReceipt(p: {
  name: string;
  number: string;
  amountKobo: number;
  plan: string;
  period: { from: string; to: string } | null;
  link: string;
}): Built {
  const period = p.period ? `, for ${longDay(p.period.from)} to ${longDay(p.period.to)}` : "";
  return {
    subject: `Your Fowlex receipt ${p.number}`,
    preheader: `${formatNaira(p.amountKobo)} for Fowlex ${p.plan}. The invoice and receipt is attached.`,
    title: "Thank you for your payment",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text:
          p.amountKobo === 0
            ? `Your deal with Fowlex covers Fowlex ${p.plan}${period}, so there was nothing to pay. The invoice ${p.number} is attached for your records.`
            : `We received **${formatNaira(p.amountKobo)}** for Fowlex ${p.plan}${period}. Your invoice and receipt ${p.number} is attached, and on your billing page. It's in your expenses too, under Software subscription.`,
      },
      { kind: "button", label: "See your billing", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
