import "server-only";

import { type Keep, OPTIONAL_SCREENS, SETUP_SCREENS, type SetupScreen } from "./rules";
import { onboardingOfBusiness } from "./signup";
import { DEFAULT_CAPACITY, houseName, MAX_SETUP_HOUSES, STARTER_CATEGORIES, starterItemsFor } from "./starter";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { businessReadOnly, subscriptionOf } from "@/lib/billing/subscriptions";
import { connectDb } from "@/lib/db";
import { listCategories, updateCategory } from "@/lib/expenses/categories-service";
import { addFarm, listFarms, updateFarm } from "@/lib/farms/manage";
import { createHouse, deleteHouse, listHouses, updateHouse } from "@/lib/houses/service";
import { nameKey } from "@/lib/inventory/rules";
import { createItem, listItems } from "@/lib/inventory/items";
import { planOf } from "@/lib/plans/service";
import { statesOf } from "@/lib/regions";
import { farmPrices, updateShop } from "@/lib/shop/service";
import { allows, workOutEntitlements } from "@/lib/plans/entitlements";
import { publicPlans } from "@/lib/plans/service";
import type { Charges } from "@/lib/money/charges";
import { chargesForBusiness } from "@/lib/money/schedule";
import { choosePayments, type PaymentChoice, paymentChoiceOf } from "@/lib/payments/online";
import { getSettings } from "@/lib/settings/service";
import { accountLabel, type Device, pinOf, securityOf, setFirstBank, setFirstPin } from "@/lib/wallets/security";
import { appOrigin } from "@/lib/emails/send";
import { inviteUser, listTeam } from "@/lib/users/service";
import { AccountModel, emailConfirmed } from "@/models/account";
import { BusinessModel } from "@/models/business";
import { OnboardingModel } from "@/models/onboarding";

/**
 * Setting a business up after sign-up (6.3): its first farm, the farm's houses, the stock it buys,
 * what it spends money on and what it sells at, one screen each. Everything is made by the real
 * services (farms, houses, stock items, expense categories, the price list), as the owner, and
 * saved as it's answered, so setup resumes where it stopped. The farm and at least one house are
 * required; the rest can wait and comes back on the getting-started checklist.
 */

export type SetupView = {
  businessName: string;
  planName: string | null;
  keeps: Keep[];
  email: string;
  emailConfirmed: boolean;
  /** The screen to resume on. */
  step: SetupScreen;
  skipped: SetupScreen[];
  /** It can't change anything until its plan is paid (a plan with no trial, or a card to check). */
  needsPayment: boolean;
  /** What paying for it takes, when it needs to: the card check, or checkout for its plan. */
  pay: { kind: "card" | "pay"; plan: string; interval: "monthly" | "yearly"; farms: number } | null;
  states: readonly string[];
  farm: { id: string; name: string; state: string; address: string } | null;
  houses: { id: string; name: string; capacity: number }[];
  /** The stock setup offers, ticked for what it keeps; `added` when the farm has it already. */
  items: { name: string; category: string; unit: string; added: boolean }[];
  categories: { key: string; name: string; on: boolean }[];
  prices: { perBird: number | null; perKg: number | null };
  /** Getting paid (6.4): how customers pay, and what each way needs. */
  /** Your team (6.5): the invites sent so far, waiting to be accepted, and who has joined. */
  team: { invites: { email: string; role: string }[]; joined: { name: string; role: string }[] };
  payments: {
    choice: PaymentChoice | null;
    /** Its plan has online payments; if not, the plan that adds them, to say so. */
    onlineAllowed: boolean;
    onlineIn: string | null;
    /** The withdrawal account ("GTBank ••••6789 (ADA OBI)") and PIN, once set. */
    bank: string | null;
    pinSet: boolean;
    /** What a ₦100,000 payment comes to, by the schedule in force (chargesForBusiness). */
    example: Charges;
    /** The farm's own account, shown to customers who pay it directly. */
    farmBank: { bankName: string; accountNumber: string; accountName: string };
  };
};

/** The example payment the charges screen works through: ₦100,000. */
export const EXAMPLE_KOBO = 10_000_000;

/** The business's setup, or a 404 for one that didn't sign up (nothing to set up). */
async function setupOf(user: CurrentUser) {
  const onboarding = await onboardingOfBusiness(user.businessId);
  if (!onboarding) throw new HttpError(404, "not_found", "This business is set up already.");
  return onboarding;
}

/** The owner at work on the farm setup made. */
async function onFarm(user: CurrentUser) {
  const onboarding = await setupOf(user);
  const farmId = onboarding.farmId ? String(onboarding.farmId) : null;
  const farm = farmId && (await listFarms(user.businessId)).find((f) => f.id === farmId && f.status === "active");
  if (!farm) throw new HttpError(409, "no_farm", "Name your farm first.", "farm");
  return { onboarding, farm, actor: { ...user, farmId: farm.id, allFarms: false, noFarm: false } };
}

/** Whether the business signed up and isn't set up yet: its owners belong in /setup. */
export async function setupPending(businessId: string) {
  await connectDb();
  const business = await BusinessModel.findOne({ _id: businessId }, { setupDoneAt: 1 }).lean();
  return business?.setupDoneAt === null;
}

/** Everything the setup screens show, to resume on any device. */
export async function setupView(user: CurrentUser): Promise<SetupView> {
  await connectDb();
  const onboarding = await setupOf(user);
  const keeps = (onboarding.answers?.keeps ?? []) as Keep[];
  const farmId = onboarding.farmId ? String(onboarding.farmId) : null;
  const [
    business,
    account,
    plan,
    farms,
    needsPayment,
    categories,
    prices,
    sub,
    entitlements,
    settings,
    security,
    pin,
    example,
    plans,
  ] = await Promise.all([
    BusinessModel.findOne({ _id: user.businessId }, { name: 1 }).lean(),
    AccountModel.findById(user.accountId, { email: 1, emailConfirmedAt: 1 }).lean(),
    planOf(user.businessId),
    listFarms(user.businessId),
    businessReadOnly(user.businessId),
    listCategories(user.businessId),
    farmPrices(user.businessId),
    subscriptionOf(user.businessId),
    workOutEntitlements(user.businessId),
    getSettings(user.businessId),
    securityOf(user.businessId),
    pinOf(user),
    chargesForBusiness(user.businessId, "payment", EXAMPLE_KOBO),
    publicPlans(),
  ]);
  const team = await listTeam(user);
  const onlineAllowed = allows(entitlements, "online_payments");
  const onlineIn = onlineAllowed
    ? null
    : ([...plans].sort((a, b) => a.monthlyKobo - b.monthlyKobo).find((p) => p.features.includes("online_payments"))
        ?.name ?? null);
  const pay =
    needsPayment && sub && plan
      ? {
          kind: sub.trialAwaitingCard ? ("card" as const) : ("pay" as const),
          plan: plan.key,
          interval: sub.interval as "monthly" | "yearly",
          farms: sub.farmsPaidFor ?? 1,
        }
      : null;
  const farm = farmId ? (farms.find((f) => f.id === farmId) ?? null) : null;
  const [houses, items] = farm ? await Promise.all([listHouses(farm.id), listItems(farm.id)]) : [[], []];
  const have = new Set(items.map((i) => nameKey(i.name)));
  const step = SETUP_SCREENS.includes(onboarding.step as SetupScreen) ? (onboarding.step as SetupScreen) : "farm-name";
  return {
    businessName: business?.name ?? "",
    planName: plan?.name ?? null,
    keeps,
    email: account?.email ?? user.email,
    emailConfirmed: account ? emailConfirmed(account) : true,
    // Nothing past the farm until it's named, nor past the houses until there's one.
    step:
      !farm && step !== "farm-name"
        ? "farm-name"
        : farm && !houses.length && laterThan(step, "houses")
          ? "houses-count"
          : step,
    skipped: (onboarding.skipped ?? []).filter((s): s is SetupScreen => OPTIONAL_SCREENS.includes(s as SetupScreen)),
    needsPayment,
    pay,
    states: statesOf(),
    farm: farm && { id: farm.id, name: farm.name, state: farm.state, address: farm.address },
    houses: houses.map((h) => ({ id: h.id, name: h.name, capacity: h.capacity })),
    items: starterItemsFor(keeps).map((i) => ({
      name: i.name,
      category: i.category,
      unit: i.unit,
      added: have.has(nameKey(i.name)),
    })),
    categories: STARTER_CATEGORIES.map((c) => {
      const own = categories.find((x) => x.key === c.key);
      return { key: c.key, name: own?.name ?? c.name, on: !own?.archived };
    }),
    team: {
      invites: team.invites.map((i) => ({ email: i.email, role: i.role })),
      joined: team.users.filter((u) => !u.isYou).map((u) => ({ name: u.name, role: u.role })),
    },
    payments: {
      choice: (settings.paymentChoice as PaymentChoice | null | undefined) ?? null,
      onlineAllowed,
      onlineIn,
      bank: security.bank ? accountLabel(security.bank) : null,
      pinSet: !!pin,
      example,
      farmBank: {
        bankName: settings.bankName ?? "",
        accountNumber: settings.accountNumber ?? "",
        accountName: settings.accountName ?? "",
      },
    },
    prices: {
      perBird: prices.find((p) => p.pricing === "perBird")?.priceKobo ?? null,
      perKg: prices.find((p) => p.pricing === "perKg")?.priceKobo ?? null,
    },
  };
}

const laterThan = (a: string, b: SetupScreen) => SETUP_SCREENS.indexOf(a as SetupScreen) > SETUP_SCREENS.indexOf(b);

/** Saves the screen they're on, so another device resumes there. */
async function saveStep(
  user: CurrentUser,
  step: unknown,
  { skipped, answered }: { skipped?: string; answered?: string } = {},
) {
  if (!SETUP_SCREENS.includes(step as SetupScreen)) throw new HttpError(400, "invalid", "That isn't a screen.");
  await OnboardingModel.updateOne(
    { businessId: user.businessId },
    {
      $set: { step },
      ...(skipped && { $addToSet: { skipped } }),
      // Answered after all: no longer skipped.
      ...(answered && { $pull: { skipped: answered } }),
    },
  );
}

/** The farm: made the first time, its name, state and address changed after. */
async function saveFarm(user: CurrentUser, input: Record<string, unknown>) {
  const onboarding = await setupOf(user);
  const state = typeof input.state === "string" ? input.state.trim() : "";
  if (state && !statesOf().includes(state))
    throw new HttpError(400, "invalid_farm", "Choose the state from the list.", "state");
  const values = { name: input.name, state, address: typeof input.address === "string" ? input.address : "" };
  const existing =
    onboarding.farmId && (await listFarms(user.businessId)).find((f) => f.id === String(onboarding.farmId));
  if (existing) return updateFarm(user, existing.id, values);
  const farm = await addFarm(user, values);
  await OnboardingModel.updateOne({ _id: onboarding._id }, { $set: { farmId: farm.id } });
  return farm;
}

/**
 * The farm's houses, as the screen lists them: each row's name and the birds it holds. Rows with
 * an id change that house, rows without make one, and houses no longer listed go (only ever ones
 * setup made: they've held no batch).
 */
async function saveHouses(user: CurrentUser, input: Record<string, unknown>) {
  const rows = Array.isArray(input.houses) ? (input.houses as Record<string, unknown>[]) : [];
  if (!rows.length) throw new HttpError(400, "invalid_house", "Add at least one house.", "houses");
  if (rows.length > MAX_SETUP_HOUSES)
    throw new HttpError(
      400,
      "invalid_house",
      `Add up to ${MAX_SETUP_HOUSES} houses here; more from Settings later.`,
      "houses",
    );
  const { actor, farm } = await onFarm(user);
  const existing = await listHouses(farm.id);
  const kept = new Set(rows.map((r) => String(r.id ?? "")));
  for (const gone of existing.filter((h) => !kept.has(h.id))) await deleteHouse(actor, gone.id);
  for (const [i, row] of rows.entries()) {
    const values = {
      name: typeof row.name === "string" && row.name.trim() ? row.name : houseName(i),
      capacity: row.capacity ?? DEFAULT_CAPACITY,
    };
    const house = existing.find((h) => h.id === row.id);
    try {
      if (house) await updateHouse(actor, house.id, { ...house, ...values }, house.version);
      else await createHouse(actor, values);
    } catch (error) {
      // Which row, so the screen can point at it.
      if (error instanceof HttpError)
        throw new HttpError(error.status, error.code, error.message, `houses.${i}.${error.field ?? "name"}`);
      throw error;
    }
  }
  return listHouses(farm.id);
}

/** Adds the starter stock items ticked (by name), leaving out any the farm has already. */
async function saveStock(user: CurrentUser, input: Record<string, unknown>) {
  const names = new Set(Array.isArray(input.items) ? input.items.map((n) => nameKey(String(n))) : []);
  const { actor, farm, onboarding } = await onFarm(user);
  const have = new Set((await listItems(farm.id)).map((i) => nameKey(i.name)));
  const keeps = (onboarding.answers?.keeps ?? []) as Keep[];
  for (const item of starterItemsFor(keeps))
    if (names.has(nameKey(item.name)) && !have.has(nameKey(item.name)))
      // No reorder alert yet: a new store is empty, and fifteen "low stock" warnings on day one help nobody.
      await createItem(actor, {
        name: item.name,
        category: item.category,
        unit: item.unit,
        unitKg: item.unitKg,
        reorderLevel: null,
        notes: "",
      });
  return listItems(farm.id);
}

/** Keeps the categories ticked and puts away (archives) the ones unticked; nothing is deleted. */
async function saveCategories(user: CurrentUser, input: Record<string, unknown>) {
  const on = new Set(Array.isArray(input.categories) ? input.categories.map(String) : []);
  if (!on.size) throw new HttpError(400, "invalid_category", "Keep at least one, or skip this for now.", "categories");
  const current = await listCategories(user.businessId);
  for (const c of STARTER_CATEGORIES) {
    const own = current.find((x) => x.key === c.key)!;
    const archived = !on.has(c.key);
    if (own.archived !== archived)
      await updateCategory(user, c.key, { name: own.name, monthlyBudgetKobo: own.monthlyBudgetKobo, archived });
  }
  return listCategories(user.businessId);
}

/** The farm's price list from what it sells birds at: a bird, a kg, or both (the bird first). */
async function savePrices(user: CurrentUser, input: Record<string, unknown>) {
  const amount = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v > 0 ? v : null);
  const perBird = amount(input.perBird);
  const perKg = amount(input.perKg);
  if (!perBird && !perKg) throw new HttpError(400, "invalid_price", "Enter a price, or skip this for now.", "prices");
  const prices = [
    ...(perBird ? [{ name: "Live bird", pricing: "perBird", priceKobo: perBird }] : []),
    ...(perKg ? [{ name: "By weight", pricing: "perKg", priceKobo: perKg }] : []),
  ];
  return updateShop(user, { prices });
}

/** The farm's own bank account for customers who pay it directly (manual payments), in Settings. */
async function saveFarmBank(user: CurrentUser, input: Record<string, unknown>) {
  const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const bankName = text(input.bankName, 80);
  const accountNumber = text(input.accountNumber, 20);
  if (!bankName || !/^\d{10}$/.test(accountNumber))
    throw new HttpError(400, "invalid_bank", "Choose the bank and enter the 10-digit account number.", "accountNumber");
  const settings = await getSettings(user.businessId);
  settings.set({ bankName, accountNumber, accountName: text(input.accountName, 120) });
  await settings.save();
  return { bankName, accountNumber };
}

/**
 * Finishes setup: the farm, a house and how customers pay are needed; then the business is set up
 * (its owners stop being sent here) and the Overview opens on its farm.
 */
async function finish(user: CurrentUser) {
  const { onboarding, farm } = await onFarm(user);
  if (!(await listHouses(farm.id)).length) throw new HttpError(409, "no_house", "Add your houses first.", "houses");
  if (!(await paymentChoiceOf(user.businessId)))
    throw new HttpError(409, "no_choice", "Say how customers pay you first.", "choice");
  const now = new Date();
  await BusinessModel.updateOne({ _id: user.businessId, setupDoneAt: null }, { $set: { setupDoneAt: now } });
  await OnboardingModel.updateOne({ _id: onboarding._id }, { $set: { doneAt: now, step: "done" } });
  return { done: true, farmId: farm.id };
}

/** One setup screen's answer, by the screen's name (`/api/setup/[step]`), then where to go next. */
export async function saveSetup(
  user: CurrentUser,
  what: string,
  input: Record<string, unknown>,
  { device, origin = appOrigin() }: { device?: Device; origin?: string } = {},
) {
  await connectDb();
  const next = input.next;
  const saved = await (async () => {
    switch (what) {
      case "farm":
        return saveFarm(user, input);
      case "houses":
        return saveHouses(user, input);
      case "stock":
        return saveStock(user, input);
      case "categories":
        return saveCategories(user, input);
      case "prices":
        return savePrices(user, input);
      case "payments":
        return choosePayments(user, input.choice);
      case "bank":
        return setFirstBank(user, input);
      case "pin":
        if (input.pin !== input.again)
          throw new HttpError(400, "pin_mismatch", "The two PINs don't match. Type it again.", "again");
        return setFirstPin(user, input, device ?? { fingerprint: "", ip: "", userAgent: "" });
      case "invite":
        // The same invite as Settings → Users: on every farm, emailed, once the email is confirmed.
        return inviteUser(
          user,
          { email: String(input.email ?? ""), role: String(input.role ?? ""), allFarms: true },
          origin,
        );
      case "farm-bank":
        return saveFarmBank(user, input);
      case "skip": {
        if (!OPTIONAL_SCREENS.includes(input.screen as SetupScreen))
          throw new HttpError(400, "required", "This one can't be skipped.");
        await saveStep(user, next, { skipped: input.screen as string });
        return null;
      }
      case "step":
        return null;
      case "finish":
        return finish(user);
    }
    throw new HttpError(404, "not_found", "Not found.");
  })();
  if (next !== undefined && what !== "skip" && what !== "finish")
    await saveStep(user, next, { answered: OPTIONAL_SCREENS.includes(what as SetupScreen) ? what : undefined });
  return { saved, view: await setupView(user) };
}
