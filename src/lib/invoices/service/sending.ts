import "server-only";

import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { takesPaymentsOnline } from "@/lib/payments/online";
import { today as lagosToday } from "@/lib/dates";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { invoiceSent } from "@/lib/emails/templates";
import { readSettings } from "@/lib/settings/service";
import { CustomerModel } from "@/models/customer";

import { load } from "./changing";
import { invoicePdf } from "./pdf";
import { type Doc, views } from "./views";

/** Emails the invoice as a PDF to the customer (again, if it was sent before). A draft becomes sent. */
export async function sendInvoice(actor: CurrentUser, id: string, origin: string, today = lagosToday()) {
  const doc = await load(actor, id);
  if (doc.state === "void") throw new HttpError(409, "void", `${doc.number} is void, so it isn't sent.`);
  const customer = await CustomerModel.findOne(
    { _id: doc.customerId, businessId: actor.businessId },
    { name: 1, email: 1 },
  ).lean();
  if (!customer?.email)
    throw new HttpError(
      409,
      "no_email",
      `Add ${customer?.name ?? "the customer"}'s email on their page to send them invoices.`,
    );
  const { bytes, filename } = await invoicePdf(actor.businessId, id, today);
  const settings = await readSettings(actor.businessId);
  const v = (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
  const { payLinkToken } = await import("@/lib/collections/service");
  // Pay now only for a business that takes payments online; otherwise its bank account says how.
  const online = await takesPaymentsOnline(actor.businessId);
  const payLink = online && v.balanceKobo > 0 ? `${origin}/pay/${await payLinkToken(actor.businessId, id)}` : "";
  const brand = await farmBrand(actor.businessId, origin);
  await sendTemplate(
    actor.businessId,
    customer.email,
    invoiceSent({
      customer: customer.name,
      farm: brand.name,
      number: doc.number,
      issueDate: v.issueDate,
      dueDate: doc.dueDate,
      totalKobo: doc.totalKobo,
      balanceKobo: v.balanceKobo,
      lines: [
        ...v.lines.map((l) => ({ description: l.description, amountKobo: l.amountKobo })),
        ...(doc.discountKobo > 0 ? [{ description: "Discount", amountKobo: -doc.discountKobo }] : []),
        ...(doc.vatKobo > 0 ? [{ description: "VAT", amountKobo: doc.vatKobo }] : []),
      ],
      payLink,
      bank:
        settings.bankName && settings.accountNumber
          ? {
              name: settings.bankName,
              account: settings.accountNumber,
              accountName: settings.accountName || brand.name,
            }
          : null,
    }),
    { origin, attachments: [{ filename, content: Buffer.from(bytes).toString("base64") }] },
  );
  doc.set({ state: doc.state === "draft" ? "sent" : doc.state, sentAt: new Date(), sentTo: customer.email });
  await doc.save();
  return (await views(actor.businessId, [doc.toObject() as unknown as Doc], today))[0];
}
