import "server-only";

import { remindersDue } from "./rules";
import { daysBetween } from "@/lib/batches/rules";
import { payLinkToken } from "@/lib/collections/service";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { farmBrand, sendTemplate } from "@/lib/emails/send";
import { invoiceOverdue } from "@/lib/emails/templates";
import { takesPaymentsOnline } from "@/lib/payments/online";
import { farmBankOf } from "@/lib/settings/rules";
import { CustomerModel } from "@/models/customer";
import { InvoiceModel } from "@/models/invoice";
import { SettingsModel } from "@/models/settings";
import { everyBusiness } from "@/lib/tenancy/jobs";

/**
 * Daily: a customer with an invoice past its due date gets a friendly reminder, with the amount and
 * a pay link, the day after it's due, then a week, two weeks and a month on. Farms that turned
 * reminders off in Settings are skipped. Returns how many were sent.
 */
export async function sendOverdueReminders(origin: string, today = lagosToday()) {
  return everyBusiness(async () => {
    await connectDb();
    const off = new Set(
      (await SettingsModel.find({ remindOverdue: false }, { businessId: 1 }).lean()).map((s) => String(s.businessId)),
    );
    const late = await InvoiceModel.find(
      {
        state: "sent",
        dueDate: { $lt: today },
        deletedAt: null,
        remindersSent: { $lt: 4 },
        $expr: { $lt: ["$paidKobo", "$totalKobo"] },
      },
      { businessId: 1, customerId: 1, number: 1, dueDate: 1, totalKobo: 1, paidKobo: 1, remindersSent: 1 },
    ).lean();
    let sent = 0;
    for (const invoice of late) {
      const businessId = String(invoice.businessId);
      const daysLate = daysBetween(invoice.dueDate, today);
      const due = remindersDue(daysLate);
      if (off.has(businessId) || due <= (invoice.remindersSent ?? 0)) continue;
      // Claimed first, so two runs at once remind once.
      const claimed = await InvoiceModel.updateOne(
        { _id: invoice._id, remindersSent: invoice.remindersSent ?? 0 },
        { $set: { remindersSent: due } },
      );
      if (!claimed.modifiedCount) continue;
      const customer = await CustomerModel.findById(invoice.customerId, { name: 1, email: 1, contactName: 1 }).lean();
      if (!customer?.email) continue;
      const brand = await farmBrand(businessId, origin);
      // Pay now for a business that takes payments online; its own bank account either way, when set.
      const online = await takesPaymentsOnline(businessId);
      const bank = farmBankOf((await SettingsModel.findOne({ businessId }).lean()) ?? {});
      await sendTemplate(
        businessId,
        customer.email,
        invoiceOverdue({
          customer: customer.contactName || customer.name,
          farm: brand.name,
          number: invoice.number,
          dueDate: invoice.dueDate,
          daysLate,
          balanceKobo: invoice.totalKobo - invoice.paidKobo,
          payLink: online ? `${origin}/pay/${await payLinkToken(businessId, String(invoice._id))}` : "",
          bank: bank && {
            name: bank.bankName,
            account: bank.accountNumber,
            accountName: bank.accountName || brand.name,
          },
        }),
        { origin },
      ).then(
        () => sent++,
        (error) => console.error("[reminders]", invoice.number, error),
      );
    }
    return sent;
  });
}
