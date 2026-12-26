import { formatNaira } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import { type Built, longDay } from "./shared";

export function paymentReceipt(p: {
  customer: string;
  farm: string;
  number: string;
  amountKobo: number;
  method: string;
  date: string;
  reference: string;
  balanceKobo: number;
  link: string;
  /**
   * The split of a payment made through Paystack (chargesFor), listed so the receipt shows what the
   * pay page showed: Paystack's fee paid by the customer on top (with what they paid in all), or
   * carried by the farm, and Fowlex's charge, carried by the farm.
   */
  charges?:
    | (Pick<Charges, "paystackFee" | "fowlexCharge" | "net"> & Partial<Pick<Charges, "feePaidBy" | "total" | "amount">>)
    | null;
}): Built {
  const paidOff = p.balanceKobo <= 0;
  const onTop = p.charges?.feePaidBy === "customer";
  // What the customer paid on top of the bill: Paystack's fee as they were asked it.
  const paidIn = p.charges?.total ?? p.amountKobo;
  const added = p.charges ? Math.max(0, paidIn - (p.charges.amount ?? p.amountKobo)) : 0;
  const carried = (label: string, minor: number) =>
    minor > 0 ? [{ label: `${label}, paid by ${p.farm}`, value: formatNaira(minor) }] : [];
  const split = !p.charges
    ? []
    : onTop
      ? [
          ...(added > 0
            ? [
                { label: "Paystack's fee, paid by you on top", value: formatNaira(added) },
                { label: "You paid in all", value: formatNaira(paidIn) },
              ]
            : []),
          ...carried("Fowlex's charge", p.charges.fowlexCharge),
          { label: `${p.farm} receives`, value: formatNaira(p.charges.net) },
        ]
      : [
          ...carried("Paystack's fee", p.charges.paystackFee),
          ...carried("Fowlex's charge", p.charges.fowlexCharge),
          { label: `${p.farm} receives`, value: formatNaira(p.charges.net) },
        ];
  return {
    subject: `Payment received: ${formatNaira(p.amountKobo)} for ${p.number}`,
    preheader: paidOff
      ? `${p.number} is paid in full. Thank you.`
      : `${formatNaira(p.balanceKobo)} is left on ${p.number}.`,
    title: "Thank you for your payment",
    greeting: `Hello ${p.customer},`,
    blocks: [
      { kind: "text", text: `${p.farm} received your payment. Keep this email as your receipt.` },
      {
        kind: "summary",
        rows: [
          { label: "Paid", value: formatNaira(p.amountKobo), strong: true },
          { label: "For", value: `Invoice ${p.number}` },
          { label: "On", value: longDay(p.date) },
          { label: "By", value: p.method },
          ...(p.reference ? [{ label: "Reference", value: p.reference }] : []),
          ...split,
          { label: "Left to pay", value: paidOff ? "Nothing: paid in full" : formatNaira(p.balanceKobo) },
        ],
      },
      ...(p.link ? [{ kind: "link", label: "See the invoice", href: p.link } as const] : []),
    ],
    reason: `You get this because you paid ${p.farm}.`,
  };
}
