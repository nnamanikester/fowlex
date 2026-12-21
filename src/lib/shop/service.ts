import { businessReadOnly } from "@/lib/billing/subscriptions";
import { businessIsOpen, requireOpen } from "@/lib/businesses/standing";
import "server-only";

import { Types } from "mongoose";

import { defaultName, type PriceDraft, type PriceOption, validatePrices } from "./prices";
import { ORDER_DAYS, type OnlineOrderInput, readyOn, validateOnlineOrder } from "./rules";
import { setActor } from "@/lib/audit/context";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { limit, RULES } from "@/lib/rate-limit";
import { layerStage } from "@/lib/batches/rules";
import type { BrandSetting } from "@/lib/brand/palette";
import { listBatches } from "@/lib/batches/service";
import { contractFor } from "@/lib/contracts/service";
import { addDays, today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { newOnlineOrder, orderConfirmed } from "@/lib/emails/templates";
import { syncOrderInvoice } from "@/lib/invoices/service";
import { orderTotal } from "@/lib/sales/rules";
import { brandOf, readSettings, withOwnName } from "@/lib/settings/service";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { planAllows } from "@/lib/plans/features";
import { normalisePhone } from "@/lib/suppliers/rules";
import { appNameOf } from "@/lib/settings/rules";
import { BusinessModel } from "@/models/business";
import { nextSequence } from "@/models/counter";
import { CustomerModel } from "@/models/customer";
import { SalesOrderModel } from "@/models/sales-order";
import { SettingsModel } from "@/models/settings";
import { FarmModel } from "@/models/farm";
import { UserModel } from "@/models/user";
import { ALL_BUSINESSES, setBusiness } from "@/lib/tenancy/context";
import { businessOfFarm } from "@/lib/tenancy/farm-business";

export type ShopSettings = { enabled: boolean; slug: string | null; delivers: boolean; prices: PriceOption[] };

type PriceDoc = {
  prices?: { _id?: unknown; name: string; pricing: string; priceKobo: number }[] | null;
  defaultPricePerKgKobo?: number | null;
};

/**
 * The farm's prices, the usual one first. A farm that only ever set a price per kg (in Settings)
 * has that one, as "By weight", until it saves a list.
 */
export function pricesOf(doc: PriceDoc | null | undefined): PriceOption[] {
  if (doc?.prices?.length)
    return doc.prices.map((p) => ({
      id: String(p._id),
      name: p.name,
      pricing: p.pricing as PriceOption["pricing"],
      priceKobo: p.priceKobo,
    }));
  return doc?.defaultPricePerKgKobo
    ? [{ id: "kg", name: defaultName("perKg"), pricing: "perKg", priceKobo: doc.defaultPricePerKgKobo }]
    : [];
}

/** The farm's prices, for orders, "Sell now" and the Sales page. */
export async function farmPrices(businessId: string) {
  await connectDb();
  return pricesOf(await SettingsModel.findOne({ businessId }, { prices: 1, defaultPricePerKgKobo: 1 }).lean());
}

/** The order page's settings, for the Sales page. */
export async function shopSettings(businessId: string): Promise<ShopSettings> {
  await readSettings(businessId);
  const doc = await SettingsModel.findOne(
    { businessId },
    { shopEnabled: 1, shopSlug: 1, shopDelivers: 1, prices: 1, defaultPricePerKgKobo: 1 },
  ).lean();
  return {
    enabled: !!doc?.shopEnabled,
    slug: doc?.shopSlug ?? null,
    delivers: doc?.shopDelivers ?? true,
    prices: pricesOf(doc),
  };
}

/**
 * A free address for the page: the business's own slug (unique across Fowlex already), with a
 * number in the rare case another business's page has it.
 */
async function freeSlug(businessId: string) {
  const business = await BusinessModel.findOne({ _id: businessId }, { slug: 1 }).lean();
  const base = business?.slug || "farm";
  for (let n = 1; n < 100; n++) {
    const slug = n === 1 ? base : `${base}-${n}`;
    // A link is one business's, across them all.
    if (!(await SettingsModel.exists({ shopSlug: slug, businessId: { $ne: businessId } }).setOptions(ALL_BUSINESSES)))
      return slug;
  }
  return `${base}-${Date.now().toString(36)}`;
}

/**
 * Turns the order page on or off, says whether the farm delivers, and saves the farm's prices
 * (per bird, per kg, or several: the usual one first). Turning it on needs a price, so customers
 * always see one; the page's address is the business's own slug, given once.
 */
export async function updateShop(actor: CurrentUser, input: Record<string, unknown>) {
  await connectDb();
  await readSettings(actor.businessId); // Makes the settings if they're not there yet.
  const doc = (await SettingsModel.findOne({ businessId: actor.businessId }))!;
  if (input.prices !== undefined) {
    const errors = validatePrices(input.prices);
    const [field] = Object.keys(errors);
    if (field) throw new HttpError(400, "invalid_shop", errors[field], field === "prices" ? field : `prices.${field}`);
    const list = (input.prices as PriceDraft[]).map((p) => ({
      ...(typeof p.id === "string" && Types.ObjectId.isValid(p.id) && { _id: p.id }),
      name: p.name.trim() || defaultName(p.pricing),
      pricing: p.pricing,
      priceKobo: p.priceKobo!,
    }));
    doc.set({ prices: list });
    // Settings' price per kg follows the list, for anything still reading it.
    const kg = list.find((p) => p.pricing === "perKg");
    if (kg) doc.set({ defaultPricePerKgKobo: kg.priceKobo });
  }
  const enabled = input.enabled === undefined ? doc.shopEnabled : input.enabled === true;
  if (enabled && !pricesOf(doc.toObject()).length)
    throw new HttpError(400, "invalid_shop", "Add your price first: customers see it on the page.", "prices");
  doc.set({
    shopEnabled: enabled,
    shopDelivers: input.delivers === undefined ? doc.shopDelivers : input.delivers === true,
    ...(enabled && !doc.shopSlug && { shopSlug: await freeSlug(actor.businessId) }),
  });
  await doc.save();
  return shopSettings(actor.businessId);
}

export type Sellable = { id: string; code: string; free: number; readyOn: string; weightGrams: number };

/**
 * The birds on offer: each batch growing or selling, its live birds less those already booked on
 * orders still to deliver, from the day it's ready (a week before its selling age), oldest first.
 * Layers are kept for their eggs: they're only on offer once their laying period is over.
 */
export async function sellable(farmId: string, today: string): Promise<Sellable[]> {
  const batches = (await listBatches(farmId, today)).filter(
    (b) =>
      (b.phase === "active" || b.phase === "selling") &&
      b.liveBirds > 0 &&
      (b.type !== "layer" || layerStage(b, today) === "spent"),
  );
  const booked = await SalesOrderModel.aggregate<{ _id: Types.ObjectId; birds: number }>([
    {
      $match: {
        businessId: await businessOfFarm(farmId),
        status: "pending",
        "lines.batchId": { $in: batches.map((b) => new Types.ObjectId(b.id)) },
      },
    },
    { $unwind: "$lines" },
    { $group: { _id: "$lines.batchId", birds: { $sum: "$lines.birds" } } },
  ]);
  const held = new Map(booked.map((r) => [String(r._id), r.birds]));
  return batches
    .map((b) => ({
      id: b.id,
      code: b.code,
      free: Math.max(0, b.liveBirds - (held.get(b.id) ?? 0)),
      readyOn: readyOn(b.placedOn, b.targetSellAgeDays, today),
      // Ready: their last weighing (or the weight they're grown to). Not yet: they'll be sold at the
      // weight they're grown to, so a young batch's weighing doesn't pull the estimate down.
      weightGrams:
        readyOn(b.placedOn, b.targetSellAgeDays, today) <= today
          ? (b.totals.lastWeight?.grams ?? b.targetWeightGrams)
          : b.targetWeightGrams,
    }))
    .filter((b) => b.free > 0)
    .sort((a, b) => a.readyOn.localeCompare(b.readyOn) || a.code.localeCompare(b.code));
}

/** The birds on offer across the business's farms (the order page is the business's). */
async function sellableIn(businessId: string, today: string) {
  const farms = await FarmModel.find({ businessId, status: "active" }, { _id: 1 }).lean();
  const each = await Promise.all(farms.map((f) => sellable(String(f._id), today)));
  return each.flat().sort((a, b) => a.readyOn.localeCompare(b.readyOn) || a.code.localeCompare(b.code));
}

export type Offer = {
  farm: { name: string; phone: string; email: string; address: string };
  /** The business's own colours for the page, or none for Fowlex's. */
  brand: BrandSetting;
  slug: string;
  /** What the farm sells at, the usual price first. */
  prices: PriceOption[];
  delivers: boolean;
  /** Birds that can be had on each day from today, for the days that have any. */
  days: { date: string; birds: number }[];
  readyNow: number;
  /** About how heavy a bird is, across what's on offer. */
  weightGrams: number;
};

async function shopFarm(slug: string) {
  await connectDb();
  if (typeof slug !== "string" || !/^[a-z0-9-]{1,60}$/.test(slug)) return null;
  // The link names the farm, and so the business.
  const doc = await SettingsModel.findOne({ shopSlug: slug, shopEnabled: true }).setOptions(ALL_BUSINESSES).lean();
  if (!doc || !pricesOf(doc).length) return null;
  // The rest of the request is that business's alone.
  setBusiness(doc.businessId);
  return { ...(await withOwnName(String(doc.businessId), doc)), priceList: pricesOf(doc) };
}

/** The business's name while it's suspended (its order page says it's unavailable); null otherwise. */
export async function shopUnavailable(slug: string): Promise<string | null> {
  const doc = await shopFarm(slug);
  return doc && !(await businessIsOpen(doc.businessId)) ? appNameOf(doc) : null;
}

/**
 * The business's name and phone while its order page is paused because it only reads (its Fowlex
 * subscription isn't paid, src/lib/billing/status.ts): no new orders; null otherwise. Invoices it's
 * already owed are still paid (the pay link, the portal, Paystack settling them).
 */
export async function shopPaused(slug: string): Promise<{ name: string; phone: string | null } | null> {
  const doc = await shopFarm(slug);
  return doc && (await businessReadOnly(doc.businessId)) ? { name: appNameOf(doc), phone: doc.phone || null } : null;
}

/** What a customer is told when the order page is paused. */
export const pausedMessage = (name: string) =>
  `${name} isn't taking orders here right now. Please contact them directly to order.`;

/** What the public order page shows, or null when there's no such page or it's off. */
export async function shopOffer(slug: string, today = lagosToday()): Promise<Offer | null> {
  const doc = await shopFarm(slug);
  if (!doc) return null;
  const businessId = String(doc.businessId);
  const batches = await sellableIn(businessId, today);
  const days: Offer["days"] = [];
  for (let n = 0; n < ORDER_DAYS; n++) {
    const date = addDays(today, n);
    const birds = batches.filter((b) => b.readyOn <= date).reduce((sum, b) => sum + b.free, 0);
    if (birds > 0) days.push({ date, birds });
  }
  const total = batches.reduce((sum, b) => sum + b.free, 0);
  const weightGrams = total ? Math.round(batches.reduce((sum, b) => sum + b.weightGrams * b.free, 0) / total) : 0;
  return {
    farm: { name: appNameOf(doc), phone: doc.phone, email: doc.email, address: doc.address },
    brand: brandOf(planAllows(await entitlementsOf(businessId), "branding") ? doc : null),
    slug: doc.shopSlug!,
    prices: doc.priceList,
    delivers: doc.shopDelivers,
    days,
    readyNow: days[0]?.date === today ? days[0].birds : 0,
    weightGrams,
  };
}

export type Placed = {
  number: string;
  birds: number;
  date: string;
  delivery: boolean;
  estimateKobo: number;
  /** Priced per bird: the amount is what they pay, not an estimate. */
  exact: boolean;
  name: string;
  phone: string;
  email: string;
  farm: Offer["farm"];
};

/**
 * A customer orders from the public page. The farm does the rest: the customer is found by phone
 * or email (or added), the birds are taken from the batches ready by that day (oldest first), the
 * order is priced by their contract or the page's price per kg and booked to deliver, and the farm
 * and the customer are emailed. The same form sent twice books once.
 */
export async function placeOnlineOrder(
  slug: string,
  input: Record<string, unknown>,
  { ip = "", today = lagosToday(), origin = "" }: { ip?: string; today?: string; origin?: string } = {},
): Promise<Placed> {
  const doc = await shopFarm(slug);
  if (!doc) throw new HttpError(404, "not_found", "This order page isn't taking orders right now.");
  await requireOpen(doc.businessId);
  if (await businessReadOnly(doc.businessId)) throw new HttpError(403, "orders_paused", pausedMessage(appNameOf(doc)));
  // A field people never see: only scripts fill it in.
  if (typeof input.website === "string" && input.website)
    throw new HttpError(400, "invalid_order", "Something's off with this form. Reload the page.");
  const businessId = String(doc.businessId);
  const text = (v: unknown) => (typeof v === "string" ? v.trim() : v);
  const values = {
    birds: input.birds,
    date: input.date,
    delivery: input.delivery,
    name: text(input.name),
    phone: text(input.phone),
    email: typeof input.email === "string" ? input.email.trim().toLowerCase() : (input.email ?? ""),
    business: text(input.business ?? ""),
    address: text(input.address ?? ""),
    notes: text(input.notes ?? ""),
  };
  // Which price: the one there is, or the one they chose.
  const option = doc.priceList.length === 1 ? doc.priceList[0] : doc.priceList.find((p) => p.id === input.priceId);
  const errors = validateOnlineOrder(values, { delivers: doc.shopDelivers });
  const [field] = Object.keys(errors) as (keyof OnlineOrderInput)[];
  if (field) throw new HttpError(400, "invalid_order", errors[field]!, field);
  const v = values as OnlineOrderInput;
  // What this order adds to the farm (the customer, the order) is the buyer's doing.
  setActor({ id: null, name: `${v.name} (order page)`, origin: "customer" });
  const phone = normalisePhone(v.phone)!;
  const requestId =
    typeof input.requestId === "string" && /^[\w-]{8,64}$/.test(input.requestId) ? input.requestId : null;
  const farm = { name: appNameOf(doc), phone: doc.phone, email: doc.email, address: doc.address };

  if (requestId) {
    const again = await SalesOrderModel.findOne({ businessId, requestId }).lean();
    if (again) return placedView(again, farm);
  }
  if (!option) throw new HttpError(400, "invalid_order", "Choose which birds you want.", "priceId");
  // A few orders from one address is a person; more is a script.
  await limit(RULES.shopOrderIp, `${slug}|${ip}`);
  if (v.date < today || v.date > addDays(today, ORDER_DAYS - 1))
    throw new HttpError(400, "invalid_order", "Choose one of the days shown.", "date");

  // Birds from the batches ready by then, oldest first.
  const batches = (await sellableIn(businessId, today)).filter((b) => b.readyOn <= v.date);
  const available = batches.reduce((n, b) => n + b.free, 0);
  if (v.birds > available)
    throw new HttpError(
      409,
      "not_enough",
      available
        ? `We have ${available.toLocaleString("en-NG")} birds for that day. Choose fewer, or a later day.`
        : "Those birds have just been ordered. Choose another day.",
      "birds",
    );
  let left = v.birds;
  const take: { batchId: string; birds: number }[] = [];
  for (const b of batches) {
    if (!left) break;
    const n = Math.min(left, b.free);
    take.push({ batchId: b.id, birds: n });
    left -= n;
  }

  const customer = await findOrAddCustomer(businessId, { ...v, phone });
  const contract = await contractFor(businessId, String(customer._id), v.date);
  const pricing = contract?.pricing ?? option.pricing;
  const priceKobo = contract?.priceKobo ?? option.priceKobo;
  const where = v.delivery ? `Deliver to: ${v.address}` : "Collecting from the farm";
  const lines = take.map((t) => ({
    ...t,
    weightGrams:
      pricing === "perKg" ? Math.round((batches.find((b) => b.id === t.batchId)?.weightGrams ?? 0) * t.birds) : 0,
    weighed: false,
    priceKobo,
    pricing,
  }));
  const which = doc.priceList.length > 1 && !contract ? option.name : "";
  const year = v.date.slice(0, 4);
  const seq = await nextSequence(businessId, `order:${year}`);
  let order;
  try {
    order = await SalesOrderModel.create({
      businessId,
      createdBy: null,
      number: `SO-${year}-${String(seq).padStart(4, "0")}`,
      customerId: customer._id,
      contractId: contract?.id ?? null,
      deliveryDate: v.date,
      // Per kg, priced on the batches' weight until the birds are weighed on the day.
      lines: lines,
      deliveryKobo: 0,
      totalKobo: orderTotal({ lines, deliveryKobo: 0 }),
      notes: [which, where, v.notes].filter(Boolean).join(". ").slice(0, 500),
      source: "online",
      contact: { name: v.name, phone, email: v.email, business: v.business, delivery: v.delivery, address: v.address },
      requestId,
    });
  } catch (error) {
    // The same form, sent twice at once: the first booked it.
    if ((error as { code?: number }).code === 11000 && requestId) {
      const again = await SalesOrderModel.findOne({ businessId, requestId }).lean();
      if (again) return placedView(again, farm);
    }
    throw error;
  }
  // Its invoice with it, not sent: the farm sends it when it's ready.
  await syncOrderInvoice(businessId, null, order._id);
  const placed = placedView(order.toObject(), farm, {
    weightGrams: batchesWeight(batches, take),
  });
  await tell(businessId, placed, String(order._id), customer.name, origin).catch((error) =>
    console.error("[shop] emails", error),
  );
  return placed;
}

const batchesWeight = (batches: Sellable[], take: { batchId: string; birds: number }[]) => {
  const birds = take.reduce((n, t) => n + t.birds, 0);
  return birds
    ? Math.round(
        take.reduce((n, t) => n + (batches.find((b) => b.id === t.batchId)?.weightGrams ?? 0) * t.birds, 0) / birds,
      )
    : 0;
};

function placedView(
  o: {
    number: string;
    deliveryDate: string;
    lines: { birds: number; priceKobo: number; pricing: string }[];
    contact?: { name?: string; phone?: string; email?: string; delivery?: boolean } | null;
  },
  farm: Offer["farm"],
  { weightGrams = 2200 }: { weightGrams?: number } = {},
): Placed {
  const birds = o.lines.reduce((n, l) => n + l.birds, 0);
  const first = o.lines[0];
  const estimateKobo =
    first.pricing === "perBird" ? birds * first.priceKobo : Math.round((birds * weightGrams * first.priceKobo) / 1000);
  return {
    number: o.number,
    birds,
    date: o.deliveryDate,
    delivery: !!o.contact?.delivery,
    estimateKobo,
    exact: first.pricing === "perBird",
    name: o.contact?.name ?? "",
    phone: o.contact?.phone ?? "",
    email: o.contact?.email ?? "",
    farm,
  };
}

/** The customer who ordered: the one with this phone or email, or a new one. */
export async function findOrAddCustomer(businessId: string, v: OnlineOrderInput & { phone: string }) {
  const found = await CustomerModel.findOne({
    businessId,
    $or: [{ phone: v.phone }, ...(v.email ? [{ email: v.email }] : [])],
  })
    .sort({ status: 1 })
    .lean();
  if (found) {
    // Fill in what the farm didn't have; never overwrite what it typed.
    const missing = {
      ...(!found.email && v.email && { email: v.email }),
      ...(!found.phone && { phone: v.phone }),
      ...(!found.address && v.address && { address: v.address }),
      ...(found.status === "archived" && { status: "active" }),
    };
    if (Object.keys(missing).length) await CustomerModel.updateOne({ _id: found._id }, { $set: missing });
    return found;
  }
  const settings = await readSettings(businessId);
  const name = v.business || v.name;
  // A name another customer already has gets the person's name beside it.
  const taken = await CustomerModel.exists({ businessId, status: "active", name }).collation({
    locale: "en",
    strength: 2,
  });
  return CustomerModel.create({
    businessId,
    createdBy: null,
    name: taken ? `${name} (${v.name})` : name,
    type: v.business ? "other" : "individual",
    contactName: v.business ? v.name : "",
    phone: v.phone,
    email: v.email,
    address: v.address,
    termsDays: settings.paymentTermsDays,
    notes: "Added from the online order page.",
  });
}

const prettyPhone = (p: string) => (/^\+234\d{10}$/.test(p) ? `0${p.slice(4, 7)} ${p.slice(7, 10)} ${p.slice(10)}` : p);

async function tell(businessId: string, p: Placed, orderId: string, customerName: string, origin: string) {
  const day = new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(`${p.date}T12:00:00Z`));
  const team = await UserModel.find(
    { businessId, role: { $in: ["owner", "sales"] }, status: "active" },
    { email: 1, name: 1 },
  ).lean();
  for (const person of team)
    await sendTemplate(
      businessId,
      person.email,
      newOnlineOrder({
        name: person.name,
        buyer: p.name,
        customer: customerName,
        birds: p.birds,
        day,
        delivery: p.delivery,
        phone: prettyPhone(p.phone),
        totalKobo: p.estimateKobo,
        link: `${origin}/sales?open=${orderId}`,
      }),
      { origin },
    );
  if (p.email)
    await sendTemplate(
      businessId,
      p.email,
      orderConfirmed({
        name: p.name,
        farm: p.farm.name,
        number: p.number,
        birds: p.birds,
        day,
        delivery: p.delivery,
        totalKobo: p.estimateKobo,
        exact: p.exact,
        phone: prettyPhone(p.phone),
        farmPhone: p.farm.phone,
      }),
      { origin },
    );
}
