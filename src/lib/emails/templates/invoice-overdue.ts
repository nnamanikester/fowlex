import { formatNaira } from "@/lib/money";
import { type Built, longDay } from "./shared";

export function invoiceOverdue(p: {
  customer: string;
  farm: string;
  number: string;
  dueDate: string;
  daysLate: number;
  balanceKobo: number;
  payLink: string;
  /** The farm's own account, for a farm customers pay directly. */
  bank?: { name: string; account: string; accountName: string } | null;
}): Built {
  return {
    subject: `Reminder: invoice ${p.number} is ${p.daysLate} day${p.daysLate === 1 ? "" : "s"} past due`,
    preheader: `${formatNaira(p.balanceKobo)} was due on ${longDay(p.dueDate)}.`,
    title: "A friendly reminder",
    greeting: `Hello ${p.customer},`,
    blocks: [
      {
        kind: "text",
        text: `Invoice **${p.number}** from ${p.farm} was due on ${longDay(p.dueDate)}, and ${formatNaira(p.balanceKobo)} is still to pay.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Invoice", value: p.number },
          { label: "Was due", value: longDay(p.dueDate) },
          { label: "Days past due", value: String(p.daysLate) },
          { label: "To pay", value: formatNaira(p.balanceKobo), strong: true },
        ],
      },
      ...(p.payLink
        ? [{ kind: "button", label: `Pay ${formatNaira(p.balanceKobo)} now`, href: p.payLink } as const]
        : []),
      ...(p.bank
        ? [
            {
              kind: "note",
              tone: "info",
              title: p.payLink ? "Or pay by bank transfer" : "Pay by bank transfer",
              text: `${p.bank.accountName}, ${p.bank.name} **${p.bank.account}**, with ${p.number} as the reference.`,
            } as const,
          ]
        : []),
      {
        kind: "text",
        text: "If you've paid already, thank you: please ignore this. Reply to us if anything looks wrong.",
      },
    ],
    reason: `You get this because an invoice from ${p.farm} is past its due date.`,
  };
}
