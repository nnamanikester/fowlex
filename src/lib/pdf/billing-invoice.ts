import "server-only";

import { naira, newDoc, pdfDay } from "@/lib/pdf";
import { today as lagosToday } from "@/lib/dates";

/** What Fowlex's invoice and receipt shows: what was stored when it was issued, nothing worked out again. */
export type BillingInvoiceForPdf = {
  number: string;
  reference: string;
  issuedAt: Date;
  paidAt: Date | null;
  channel: string | null;
  seller: { name: string; address: string; taxNumber: string };
  buyer: { name: string; email: string };
  planName: string;
  interval: string;
  farms: number;
  periodStart: Date | null;
  periodEnd: Date | null;
  lines: { label: string; amount: number }[];
  discountKobo: number;
  baseKobo: number;
  vatKobo: number;
  vatRate: number;
  totalKobo: number;
};

const CHANNELS: Record<string, string> = {
  card: "card",
  bank_transfer: "bank transfer",
  bank: "bank",
  ussd: "USSD",
  deal: "your deal with Fowlex",
};

/**
 * Fowlex's invoice and receipt for a subscription payment, in Fowlex's own brand (never the
 * business's): Fowlex's name, address and tax number, who it's billed to, the period, each line of
 * the price as charged, VAT, and the total paid. A ₦0 one (a deal made the period free) says so.
 */
export async function billingInvoicePdf(inv: BillingInvoiceForPdf) {
  const doc = await newDoc({
    title: `Fowlex invoice ${inv.number}`,
    kind: "Invoice and receipt",
    reference: inv.number,
    brand: { name: inv.seller.name, address: inv.seller.address, colours: null },
    status: { label: "Paid", tone: "success" },
  });
  const day = (d: Date | null) => (d ? pdfDay(lagosToday(d)) : "—");
  doc.facts([
    { label: "Issued", value: day(inv.issuedAt) },
    { label: "Paid", value: day(inv.paidAt) },
    { label: "Period", value: inv.periodStart ? `${day(inv.periodStart)} to ${day(inv.periodEnd)}` : "—" },
    { label: "Total", value: naira(inv.totalKobo), strong: true },
  ]);
  doc.parties([
    { label: "Billed to", lines: [inv.buyer.name, inv.buyer.email] },
    {
      label: "From",
      lines: [inv.seller.name, inv.seller.address, inv.seller.taxNumber ? `Tax number ${inv.seller.taxNumber}` : ""],
    },
  ]);
  const rows = inv.lines.filter((l) => !/^VAT\b/.test(l.label));
  doc.table({
    columns: [{ header: "Description" }, { header: "Amount", width: 110, align: "right" }],
    rows: rows.map((l) => [l.label, naira(l.amount)]),
    size: 9,
    empty: `Fowlex ${inv.planName}, ${inv.interval}`,
  });
  doc.totals([
    { label: "Subtotal", value: naira(inv.baseKobo - inv.discountKobo) },
    { label: inv.vatRate ? `VAT ${inv.vatRate}%` : "VAT", value: naira(inv.vatKobo) },
    { label: "Total", value: naira(inv.totalKobo), strong: true },
  ]);
  doc.due("Paid", naira(inv.totalKobo), {
    note:
      inv.totalKobo === 0 ? "Nothing to pay: your deal covers it" : `by ${CHANNELS[inv.channel ?? ""] ?? "Paystack"}`,
  });
  doc.note("About this payment", [
    `Fowlex ${inv.planName}, ${inv.interval}, for ${inv.farms} farm${inv.farms === 1 ? "" : "s"}. Paystack reference ${inv.reference}.`,
  ]);
  return {
    bytes: await doc.save(`${inv.seller.name} · Invoice ${inv.number}`),
    filename: `Fowlex invoice ${inv.number}.pdf`,
    text: doc.drawnText(),
  };
}
