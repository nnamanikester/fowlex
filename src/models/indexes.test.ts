import { describe, expect, it } from "vitest";

import { ALL_MODELS } from "./index";
import { levelOf } from "./plugins/base";

/**
 * With many businesses in one database, a query is fast only if its index narrows to one business
 * (or one farm) first. Every index on a business-level model starts with businessId, on a
 * farm-level one with farmId, unless it's listed here with why it may not.
 */
const ALLOWED: Record<string, string> = {
  // A unique key looked up before anyone knows whose it is: a public link, a webhook, a token.
  'BillingInvoice {"number":1}': "Fowlex's own invoice number, unique across Fowlex.",
  'BillingInvoice {"paymentId":1}': "One invoice per Fowlex payment, unique across Fowlex.",
  'BillingPayment {"reference":1}': "Paystack's reference, looked up by the webhook before the business is known.",
  'Collection {"reference":1}': "Paystack's reference, looked up by the webhook before the business is known.",
  'Invite {"tokenHash":1}': "The invite link's token, looked up before the person signs in.",
  'Invite {"email":1}': "Invites to an email, across businesses, when that person signs up or joins.",
  'Invoice {"payToken":1}': "The public pay link's token, looked up before the business is known.",
  'Payout {"reference":1}': "Paystack's reference, looked up by the transfer webhook.",
  'Withdrawal {"reference":1}': "Paystack's reference, looked up by the transfer webhook.",
  'Settings {"shopSlug":1}': "The public order page's address, looked up before the business is known.",
  'SupportRequest {"number":1}': "Fowlex's own support thread number, unique across Fowlex.",
  'StockMovement {"transfer.id":1}': "Both halves of a farm-to-farm transfer, by the transfer's own id.",
  // A link to one record by its id (unique across Fowlex), so it already names one business's.
  'Asset {"expenseId":1}': "The expense an asset was bought with: one record's id.",
  'Payout {"expenseId":1}': "The expense a payout pays: one record's id.",
  'Expense {"recurringId":1,"period":1}': "One expense per repeat and period: the repeat's own id.",
  'Expense {"source.kind":1,"source.id":1}': "What booked an expense (a payment, a run): one record's id.",
  'StockMovement {"source.kind":1,"source.id":1,"itemId":1}': "The record a movement came from: one record's id.",
  'Customer {"userId":1}': "A portal login's customer: one membership's id.",
  'User {"accountId":1}': "A person's memberships in every business: one account's id, at sign-in.",
  // A parent's id, itself one farm's records.
  'Batch {"houseId":1}': "A house's batches: the house is one farm's.",
  'DailyLog {"batchId":1,"date":1}': "A batch's logs: the batch is one farm's.",
  'HealthEvent {"batchId":1,"scheduleKey":1}': "A batch's health events: the batch is one farm's.",
  'EggSetting {"flockId":1}': "A flock's settings: the flock is one farm's.",
  'EggSetting {"incubatorId":1}': "An incubator's settings: the incubator is one farm's.",
  'Attendance {"employeeId":1,"date":1}': "A person's attendance: the employee is one business's.",
  // A record of one farm or the whole business: the farm's own list.
  'Asset {"farmId":1}': "One farm's assets; shared ones are found by businessId.",
  'Expense {"farmId":1}': "One farm's expenses; shared ones are found by businessId.",
  'RecurringExpense {"farmId":1}': "One farm's repeats; shared ones are found by businessId.",
  'ForecastSnapshot {"farmId":1}': "One farm's forecasts.",
  // Fowlex's own scans across every business: a daily job, or the console.
  'Subscription {"status":1,"currentPeriodEnd":1}': "The billing job: renewals due, across businesses.",
  'Subscription {"status":1,"graceEndsAt":1}': "The billing job: grace ending, across businesses.",
  'Subscription {"status":1,"nextRetryAt":1}': "The billing job: retries due, across businesses.",
  'Subscription {"status":1,"trialEndsAt":1}': "The billing job: trials ending, across businesses.",
  'Subscription {"nextChargeAt":1}': "The console's Subscriptions desk, sorted by next charge, across businesses.",
  'Deal {"endsAt":1,"endNoticeSentAt":1}': "The billing job: deals ending, across businesses.",
  'BillingInvoice {"emailedAt":1}': "The billing job: invoices still to email, across businesses.",
  'RecurringExpense {"active":1,"nextDue":1}': "The recurring job: repeats due, across businesses.",
  'Withdrawal {"status":1,"createdAt":1}': "The console's withdrawals and the settle pass, across businesses.",
  'SupportRequest {"status":1,"lastMessageAt":-1}': "The console's support inbox, across businesses.",
  'SupportRequest {"status":1,"assignee.id":1,"awaitingSince":1}':
    "The console's support queues (who's on it, due first), across businesses.",
  'ExportJob {"status":1,"createdAt":1}': "The export job: exports waiting to be built, across businesses.",
  'WalletSecurity {"frozen.at":-1}': "The console's frozen businesses, across businesses (only the frozen are in it).",
};

/** Every index whose first key isn't the model's tenant key, as `Model {key: dir}`. */
function offending() {
  const out: string[] = [];
  for (const model of ALL_MODELS) {
    const level = levelOf(model.schema);
    if (!level || level === "none") continue;
    const lead = level === "farm" ? "farmId" : "businessId";
    for (const [fields, options] of model.schema.indexes()) {
      // MongoDB's own expiry (a TTL index) is housekeeping, never a query.
      if (options?.expireAfterSeconds !== undefined) continue;
      if (Object.keys(fields)[0] !== lead) out.push(`${model.modelName} ${JSON.stringify(fields)}`);
    }
  }
  return out.sort();
}

describe("indexes", () => {
  it("start with businessId on a business's records and farmId on a farm's, unless listed with a reason", () => {
    expect(offending().filter((index) => !ALLOWED[index])).toEqual([]);
  });

  it("list no exception that isn't needed", () => {
    const now = new Set(offending());
    const models = new Set(ALL_MODELS.map((m) => m.modelName));
    // An exception for a model not in this build yet is left for when it arrives.
    expect(Object.keys(ALLOWED).filter((index) => models.has(index.split(" ")[0]) && !now.has(index))).toEqual([]);
  });

  it("know every model's level", () => {
    const unknown = ALL_MODELS.filter(
      (m) => "businessId" in m.schema.paths && "deletedAt" in m.schema.paths && !levelOf(m.schema),
    ).map((m) => m.modelName);
    expect(unknown).toEqual([]);
  });
});
