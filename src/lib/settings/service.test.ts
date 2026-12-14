import { describe, expect, it } from "vitest";

import { formatInvoiceNumber, validateSettings } from "./rules";
import { getSettings, nextInvoiceNumber, readSettings, updateSettings } from "./service";
import { HttpError } from "@/lib/auth/guard";
import { runAs } from "@/lib/audit/context";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { SettingsModel } from "@/models/settings";
import { actor as signedIn, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** An owner on a farm of their own, signed in and seated for this test. */
async function actor() {
  const someone = signedIn({ email: "a@f.com" });
  await seatActors();
  return someone;
}
const NOV = new Date("2026-11-26T12:00:00Z");

describe("settings", () => {
  it("starts with the defaults, once per business", async () => {
    const { businessId } = await actor();
    await BusinessModel.updateOne({ _id: businessId }, { name: "Green Acres" });
    const settings = await readSettings(businessId);
    expect(settings).toMatchObject({
      // None set: the business's own name.
      businessName: "Green Acres",
      invoicePrefix: "INV",
      nextInvoiceNumber: 1,
      paymentTermsDays: 14,
      vatEnabled: false,
      remindOverdue: true,
      vatRateBps: 750,
      expenseApprovalLimitKobo: 10_000_000,
      defaultPricePerKgKobo: null,
      overheadMethod: "bird-days",
      stockingDensity: 10,
      houseRestDays: 14,
    });
    await Promise.all([getSettings(businessId), getSettings(businessId), getSettings(businessId)]);
    expect(await SettingsModel.countDocuments({ businessId })).toBe(1);
    expect((await getSettings(businessId)).businessName).toBe("");
  });

  it("keeps no business name until one is set, so the business's own name carries on", async () => {
    const a = await actor();
    await BusinessModel.updateOne({ _id: a.businessId }, { name: "Green Acres" });
    // The form saved as it came: still none set.
    const saved = await updateSettings(a, { ...(await readSettings(a.businessId)), phone: "0803" });
    expect(saved.businessName).toBe("Green Acres");
    expect((await getSettings(a.businessId)).businessName).toBe("");
    await BusinessModel.updateOne({ _id: a.businessId }, { name: "Green Acres Farms" });
    expect((await readSettings(a.businessId)).businessName).toBe("Green Acres Farms");
    // Named: it's the settings' own from then on.
    await updateSettings(a, { ...(await readSettings(a.businessId)), businessName: "Green Acres Ltd" });
    await BusinessModel.updateOne({ _id: a.businessId }, { name: "Something Else" });
    expect((await readSettings(a.businessId)).businessName).toBe("Green Acres Ltd");
  });

  it("changing the invoice prefix changes the number on the next invoice", async () => {
    const a = await actor();
    expect(await nextInvoiceNumber(a.businessId, { now: NOV })).toBe("INV-2026-0001");
    await updateSettings(a, { ...(await readSettings(a.businessId)), invoicePrefix: "fwx" });
    expect(await nextInvoiceNumber(a.businessId, { now: NOV })).toBe("FWX-2026-0002");
  });

  it("never gives two invoices the same number, even at the same moment", async () => {
    const { businessId } = await actor();
    const numbers = await Promise.all(Array.from({ length: 25 }, () => nextInvoiceNumber(businessId, { now: NOV })));
    expect(new Set(numbers).size).toBe(25);
    expect(numbers.map((n) => Number(n.slice(-4))).sort((x, y) => x - y)).toEqual(
      Array.from({ length: 25 }, (_, i) => i + 1),
    );
  });

  it("audits an owner changing the next number, but not each invoice taking one", async () => {
    const a = await actor();
    await nextInvoiceNumber(a.businessId, { now: NOV });
    await nextInvoiceNumber(a.businessId, { now: NOV });
    expect(await AuditLogModel.countDocuments({ businessId: a.businessId, action: "update" })).toBe(0);
    await runAs({ id: a.id, name: "Ada" }, async () =>
      updateSettings(a, { ...(await readSettings(a.businessId)), nextInvoiceNumber: 50 }),
    );
    const [row] = await AuditLogModel.find({ businessId: a.businessId, action: "update" }).lean();
    expect(row.changes).toEqual([{ field: "nextInvoiceNumber", before: 3, after: 50 }]);
  });

  it("refuses bad values, naming the field", async () => {
    const a = await actor();
    const good = await readSettings(a.businessId);
    const error = await updateSettings(a, { ...good, accountNumber: "12345" }).catch((e: HttpError) => e);
    expect(error).toBeInstanceOf(HttpError);
    expect(error).toMatchObject({ status: 400, field: "accountNumber" });
    expect((await readSettings(a.businessId)).accountNumber).toBe("");
  });
});

describe("validateSettings", () => {
  const base = {
    businessName: "Fowlex Farms",
    address: "",
    phone: "",
    email: "",
    invoicePrefix: "INV",
    nextInvoiceNumber: 1,
    paymentTermsDays: 14,
    vatEnabled: false,
    remindOverdue: true,
    vatRateBps: 750,
    bankName: "",
    accountNumber: "",
    accountName: "",
    expenseApprovalLimitKobo: 10_000_000,
    defaultPricePerKgKobo: null,
    stockingDensity: 10,
    houseRestDays: 14,
  };
  it("accepts the defaults", () => expect(validateSettings(base)).toEqual({}));
  it.each([
    ["invoicePrefix", "INVOICE"],
    ["invoicePrefix", "in v"],
    ["nextInvoiceNumber", 0],
    ["nextInvoiceNumber", 1.5],
    ["paymentTermsDays", 400],
    ["vatRateBps", -1],
    ["accountNumber", "01234abcde"],
    ["email", "not-an-email"],
    ["businessName", " "],
    ["expenseApprovalLimitKobo", 10.5],
    ["defaultPricePerKgKobo", -100],
    ["stockingDensity", 0],
    ["stockingDensity", 41],
    ["stockingDensity", 10.25],
    ["houseRestDays", -1],
    ["houseRestDays", 3.5],
  ])("refuses %s = %j", (field, value) => {
    expect(validateSettings({ ...base, [field]: value })).toHaveProperty(field);
  });
  it("formats invoice numbers", () => expect(formatInvoiceNumber("INV", 2026, 7)).toBe("INV-2026-0007"));
});
