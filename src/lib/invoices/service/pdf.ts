import "server-only";

import { type InvoiceStatus } from "../rules";
import { HttpError } from "@/lib/auth/guard";
import { paletteFor } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { today as lagosToday } from "@/lib/dates";
import { naira, newDoc, pdfDay, type Tone } from "@/lib/pdf";
import { readSettings } from "@/lib/settings/service";
import { CustomerModel } from "@/models/customer";

import { getInvoice } from "./lists";

/** The invoice as a PDF: the farm, who it's for, each line, the totals, and how to pay. */
export async function invoicePdf(businessId: string, id: string, today = lagosToday()) {
  const invoice = await getInvoice(businessId, id, today);
  if (!invoice) throw new HttpError(404, "not_found", "That invoice isn't here any more.");
  const [settings, customer] = await Promise.all([
    readSettings(businessId),
    CustomerModel.findOne({ _id: invoice.customerId, businessId }).setOptions({ withDeleted: true }).lean(),
  ]);
  const name = settings.businessName || "Farm";
  const status = STATUS_PILL[invoice.status];
  const doc = await newDoc({
    title: `Invoice ${invoice.number}`,
    kind: "Invoice",
    reference: invoice.number,
    brand: {
      name,
      address: settings.address,
      phone: settings.phone,
      email: settings.email,
      colours: paletteFor(settings, await entitlementsOf(businessId)),
    },
    ...(status && { status }),
  });

  doc.facts([
    { label: "Issued", value: pdfDay(invoice.issueDate) },
    { label: "Due", value: pdfDay(invoice.dueDate) },
    { label: "Total", value: naira(invoice.totalKobo) },
    {
      label: invoice.state === "void" ? "Void" : "Balance due",
      value: naira(invoice.state === "void" ? 0 : invoice.balanceKobo),
      strong: true,
    },
  ]);
  doc.parties([
    {
      label: "Billed to",
      lines: [
        invoice.customerName,
        customer?.contactName ?? "",
        customer?.address ?? "",
        customer?.phone ?? "",
        customer?.email ?? "",
      ],
    },
    { label: "From", lines: [name, settings.address, settings.phone, settings.email] },
  ]);
  doc.table({
    columns: [{ header: "Description" }, { header: "Amount", width: 104, align: "right" }],
    rows: invoice.lines.map((l) => [l.description, naira(l.amountKobo)]),
    size: 9,
    empty: "No lines on this invoice.",
  });
  doc.totals([
    { label: "Subtotal", value: naira(invoice.subtotalKobo) },
    ...(invoice.discountKobo ? [{ label: "Discount", value: naira(-invoice.discountKobo) }] : []),
    ...(invoice.vatRateBps ? [{ label: `VAT ${invoice.vatRateBps / 100}%`, value: naira(invoice.vatKobo) }] : []),
    { label: "Total", value: naira(invoice.totalKobo), strong: true },
    ...(invoice.paidKobo ? [{ label: "Paid", value: naira(-invoice.paidKobo) }] : []),
  ]);
  if (invoice.state === "void")
    doc.note("This invoice is void", [invoice.voidReason || "Nothing is owed on it."], "danger");
  else {
    doc.due(invoice.balanceKobo > 0 ? "Balance due" : "Paid in full", naira(invoice.balanceKobo), {
      note: invoice.balanceKobo > 0 ? `by ${pdfDay(invoice.dueDate)}` : "Thank you",
    });
    if (invoice.balanceKobo > 0 && settings.bankName && settings.accountNumber)
      doc.note("How to pay", [
        `Transfer to ${settings.accountName || name}, ${settings.bankName} ${settings.accountNumber}.`,
        `Use ${invoice.number} as the reference, so we can match your payment.`,
      ]);
  }
  if (invoice.notes) doc.note("Notes", [invoice.notes]);

  return {
    bytes: await doc.save(`${name} · Invoice ${invoice.number}`),
    filename: `Invoice ${invoice.number}.pdf`.replace(/[^\w .-]/g, ""),
  };
}

/** The pill beside "Invoice": where it stands, at a glance. */
const STATUS_PILL: Partial<Record<InvoiceStatus, { label: string; tone: Tone }>> = {
  draft: { label: "Draft", tone: "neutral" },
  "part-paid": { label: "Part paid", tone: "warning" },
  paid: { label: "Paid", tone: "success" },
  overdue: { label: "Overdue", tone: "danger" },
  void: { label: "Void", tone: "danger" },
};
