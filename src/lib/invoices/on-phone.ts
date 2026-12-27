import type { InvoiceView } from "@/lib/invoices/service/views";
import type { Outgoing } from "@/lib/offline/outbox";

/*
 * An invoice made on this phone with no signal (docs/offline.md, "Invoices, contracts and payments"):
 * its id is made on the phone, so sending it and a payment on it are saved after it. Its number
 * (INV-2026-0042) is the server's, given when it lands; only then is its PDF made and emailed.
 */
export const INVOICES = "/api/invoices";

/** "Invoice (number when it sends)": a waiting invoice, as a list says it. */
export const ON_PHONE_NAME = "Invoice (number when it sends)";

/** What the flow says once an invoice is kept on the phone. */
export function invoiceOnPhoneWords(customer: string, emailed: boolean) {
  return `Invoice for ${customer} saved on this phone. It gets its number when it sends${
    emailed ? `, and will be emailed to ${customer} when you're online` : ""
  }.`;
}

/** A waiting invoice as a screen holds it, carrying the save it waits on. */
export function invoiceOnPhone({
  id,
  queued,
  customerName,
  totalKobo,
}: {
  id: string;
  queued: string;
  customerName: string;
  totalKobo: number;
}): InvoiceView & { queued: string } {
  return {
    id,
    queued,
    version: 0,
    number: ON_PHONE_NAME,
    customerId: "",
    customerName,
    customerEmail: "",
    orderIds: [],
    farmIds: [],
    lines: [],
    issueDate: "",
    dueDate: "",
    subtotalKobo: totalKobo,
    discountKobo: 0,
    vatRateBps: null,
    vatKobo: 0,
    totalKobo,
    paidKobo: 0,
    balanceKobo: totalKobo,
    notes: "",
    state: "draft",
    status: "draft",
    sentAt: null,
    sentTo: "",
    voidReason: "",
  } as InvoiceView & { queued: string };
}

/** The invoices made on this phone and waiting to send: whose, and whether an email waits behind each. */
export function invoicesOnPhone(queued: Outgoing[]) {
  return queued
    .filter((q) => q.url === INVOICES && (q.method ?? "POST") === "POST" && typeof q.body.id === "string")
    .map((q) => {
      const id = q.body.id as string;
      return {
        id,
        requestId: q.requestId,
        label: q.label,
        emailed: queued.some((o) => o.url === `${INVOICES}/${id}/send`),
        paid: queued.filter((o) => o.url === `${INVOICES}/${id}/payments`).length,
      };
    });
}
