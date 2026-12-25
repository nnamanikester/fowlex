import type { Block } from "../layout";
import { formatNaira } from "@/lib/money";
import { type Built, longDay } from "./shared";

export type InvoiceLine = { description: string; amountKobo: number };

export function invoiceSent(p: {
  customer: string;
  farm: string;
  number: string;
  issueDate: string;
  dueDate: string;
  totalKobo: number;
  balanceKobo: number;
  lines: InvoiceLine[];
  payLink: string;
  bank: { name: string; account: string; accountName: string } | null;
}): Built {
  const blocks: Block[] = [
    { kind: "text", text: `Here is invoice **${p.number}** from ${p.farm}. The PDF is attached.` },
    {
      kind: "summary",
      rows: [
        { label: "Invoice", value: p.number },
        { label: "Issued", value: longDay(p.issueDate) },
        { label: "Due", value: longDay(p.dueDate) },
        ...(p.balanceKobo !== p.totalKobo ? [{ label: "Total", value: formatNaira(p.totalKobo) }] : []),
        { label: "To pay", value: formatNaira(p.balanceKobo), strong: true },
      ],
    },
  ];
  if (p.payLink) {
    blocks.push(
      { kind: "button", label: `Pay ${formatNaira(p.balanceKobo)} now`, href: p.payLink },
      { kind: "text", text: "Pay it online, by card, bank app, USSD or transfer, on any phone." },
    );
  }
  if (p.lines.length)
    blocks.push({
      kind: "table",
      head: ["What for", "Amount"],
      rows: p.lines.map((l) => [l.description, formatNaira(l.amountKobo)]),
      foot: ["Total", formatNaira(p.totalKobo)],
    });
  if (p.bank)
    blocks.push({
      kind: "note",
      tone: "info",
      title: p.payLink ? "Or pay by bank transfer" : "Pay by bank transfer",
      text: `${p.bank.accountName}, ${p.bank.name} **${p.bank.account}**, with ${p.number} as the reference.`,
    });
  return {
    subject: `Invoice ${p.number} from ${p.farm}: ${formatNaira(p.balanceKobo)}`,
    preheader: `${formatNaira(p.balanceKobo)} due on ${longDay(p.dueDate)}.`,
    title: `Invoice ${p.number}`,
    greeting: `Hello ${p.customer},`,
    blocks,
    reason: `You get this because ${p.farm} invoiced you.`,
  };
}
