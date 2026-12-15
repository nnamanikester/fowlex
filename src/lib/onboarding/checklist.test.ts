import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { checklistFor, dismissChecklist } from "./checklist";
import { confirmByCode } from "./email";
import { saveSetup } from "./setup";
import { makeBusiness, saveSignup, signUp } from "./signup";
import type { CurrentUser } from "@/lib/auth/current-user";
import { createBatch } from "@/lib/batches/service";
import { createCustomer } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { sendInvoice } from "@/lib/invoices/service";
import { createLog } from "@/lib/logs/service";
import { resetSimulator } from "@/lib/paystack/simulator";
import { quickSale } from "@/lib/sales/quick";
import { inBusiness } from "@/lib/tenancy/context";
import { inviteUser } from "@/lib/users/service";
import { createItem } from "@/lib/inventory/items";
import { recordHomeScreen } from "@/lib/install/service";
import { updateShop } from "@/lib/shop/service";
import { SettingsModel } from "@/models/settings";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.stubEnv("PAYSTACK_SECRET_KEY", "");
  vi.stubEnv("PAYSTACK_SIMULATE", "1");
  resetSimulator();
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});
afterEach(() => vi.unstubAllEnvs());

const TODAY = "2026-12-15";
const ORIGIN = "https://app.fowlex.com";
const keys = (c: Awaited<ReturnType<typeof checklistFor>>) =>
  c?.items.map((i) => `${i.key}${i.done ? " ✓" : ""}`) ?? null;

/** Ada signed up and finished setup, skipping the team, the stock and the prices. */
async function adaSetUp({ confirm = true, payments = "manual" as "manual" | "online" } = {}) {
  const account = await signUp(
    { name: "Ada Obi", phone: "08031234567", email: "ada@gmail.com", password: "sunrise-poultry-1", terms: true },
    { origin: ORIGIN },
  );
  if (confirm) await confirmByCode(String(account._id), /\b(\d{6})\b/.exec(outbox().at(-1)!.text)![1]);
  await saveSignup(String(account._id), { businessName: "Sunrise Poultry", keeps: ["broilers"] });
  const { member } = await makeBusiness(String(account._id));
  const owner: CurrentUser = {
    id: String(member._id),
    accountId: String(account._id),
    businessId: String(member.businessId),
    farmId: String(member._id),
    access: { allFarms: true, farmIds: [] },
    name: "Ada Obi",
    email: "ada@gmail.com",
    role: "owner",
  };
  const step = (what: string, body: Record<string, unknown> = {}) =>
    inBusiness(owner.businessId, () => saveSetup(owner, what, body, { origin: ORIGIN }));
  const { view } = await step("farm", { name: "Ikorodu farm" });
  await step("houses", { houses: [{ name: "House 1", capacity: 1000 }] });
  for (const screen of ["stock", "prices", "team"]) await step("skip", { screen, next: "done" });
  await step("payments", { choice: payments });
  if (payments === "manual") await step("skip", { screen: "farm-bank", next: "team" });
  // Before setup is finished there's no card: setup itself is the list.
  expect(await inBusiness(owner.businessId, () => checklistFor(owner))).toBeNull();
  await step("finish");
  const onFarm = { ...owner, farmId: view.farm!.id };
  const list = () => inBusiness(owner.businessId, () => checklistFor(owner));
  return { owner, onFarm, list };
}

describe("the getting-started checklist", () => {
  it("booking a batch ticks its item, and the card goes away when all are done", async () => {
    const { owner, onFarm, list } = await adaSetUp();
    expect(keys(await list())).toEqual([
      "setup ✓",
      "batch",
      "log",
      "home-screen",
      "customer",
      "invoice",
      "farm-bank",
      "team",
      "stock",
      "prices",
    ]);
    expect(await list()).toMatchObject({ done: 1, total: 10 });

    const house = (await inBusiness(owner.businessId, () => saveSetup(owner, "step", {}))).view.houses[0];
    const { batch } = await inBusiness(owner.businessId, () =>
      createBatch(
        onFarm,
        {
          houseId: house.id,
          placedOn: "2026-12-01",
          breed: "Ross 308",
          delivered: 500,
          pricePerChickKobo: 85_000,
          targetSellAgeDays: 42,
          targetWeightGrams: 2200,
        },
        { confirm: true },
        TODAY,
      ),
    );
    expect((await list())!.items.find((i) => i.key === "batch")).toMatchObject({ done: true });
    expect(await list()).toMatchObject({ done: 2, total: 10 });

    // The rest, each through the app's own services.
    await inBusiness(owner.businessId, async () => {
      await createLog(onFarm, { batchId: batch.id, date: "2026-12-02", deaths: 2, feedKg: 40 }, {}, TODAY);
      await createCustomer(onFarm, { name: "The Grill", type: "lounge", phone: "08031234567", email: "pay@grill.ng" });
      const { invoice } = await quickSale(
        onFarm,
        { birds: 10, pricing: "perBird", priceKobo: 500_000, paidBy: "later", phone: "0803 123 4567" },
        TODAY,
      );
      await sendInvoice(onFarm, invoice.id, ORIGIN, TODAY);
      await inviteUser(owner, { email: "musa@gmail.com", role: "staff" }, ORIGIN);
      await createItem(onFarm, { name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 });
      await updateShop(owner, { prices: [{ name: "Live bird", pricing: "perBird", priceKobo: 750_000 }] });
    });
    expect(keys(await list())).toEqual([
      "setup ✓",
      "batch ✓",
      "log ✓",
      "home-screen",
      "customer ✓",
      "invoice ✓",
      "farm-bank",
      "team ✓",
      "stock ✓",
      "prices ✓",
    ]);
    // Opened from the home screen: the app reports it, and the item ticks.
    await recordHomeScreen(owner);
    expect((await list())!.items.find((i) => i.key === "home-screen")).toMatchObject({
      title: "Add Fowlex to your home screen",
      done: true,
    });
    // The bank account, as Settings saves it.
    await SettingsModel.updateOne(
      { businessId: owner.businessId },
      { $set: { bankName: "Guaranty Trust Bank", accountNumber: "0123456789" } },
    );
    expect(await list()).toBeNull();
  });

  it("asks for the email first when it isn't confirmed, and online payments to be finished", async () => {
    const { list } = await adaSetUp({ confirm: false, payments: "online" });
    expect(keys(await list())).toEqual([
      "setup ✓",
      "email",
      "batch",
      "log",
      "home-screen",
      "customer",
      "invoice",
      "payments",
      "team",
      "stock",
      "prices",
    ]);
    expect((await list())!.items[1]).toMatchObject({ title: "Confirm your email", href: "#confirm-email" });
  });

  it("can be closed for good, and is the owner's alone", async () => {
    const { owner, list } = await adaSetUp();
    expect(await inBusiness(owner.businessId, () => checklistFor({ ...owner, role: "manager" }))).toBeNull();
    await expect(
      inBusiness(owner.businessId, () => dismissChecklist({ ...owner, role: "manager" })),
    ).rejects.toMatchObject({
      status: 403,
    });
    await inBusiness(owner.businessId, () => dismissChecklist(owner));
    expect(await list()).toBeNull();
  });
});
