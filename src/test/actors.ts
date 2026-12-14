import mongoose from "mongoose";

import type { CurrentUser } from "@/lib/auth/current-user";
import { hashPassword } from "@/lib/auth/hash";
import type { Role } from "@/lib/auth/permissions";
import { AccountModel } from "@/models/account";
import { UserModel } from "@/models/user";

const id = () => String(new mongoose.Types.ObjectId());

/** Every farm a test's actors work on, with its business: made again after each wipe. */
const seats = new Map<string, string>();

/** Who works on every farm when nobody says otherwise: those who run, keep the books of, or manage it. */
const onEveryFarm = (role: Role) => role === "owner" || role === "finance" || role === "manager";

/**
 * Someone signed in, for a test: an owner named Ada unless `fields` say otherwise, on a farm of
 * their own business. Pass `farmId` (and `businessId`) to put them on another actor's farm; the
 * business follows the farm. Owners, finance and managers work on every farm of the business,
 * others on theirs, unless `access` says otherwise. The business and farm are real records, made
 * before each test (setupTestDb); an actor made inside a test needs `await seatActors()` before
 * writing. Their membership and account aren't: `seatMember()` makes them, for a test that needs
 * them in the database.
 */
export function actor(fields: Partial<CurrentUser> = {}): CurrentUser {
  const farmId = fields.farmId ?? id();
  const businessId = fields.businessId ?? seats.get(farmId) ?? id();
  seats.set(farmId, businessId);
  const role = fields.role ?? "owner";
  const access = fields.access ?? { allFarms: onEveryFarm(role), farmIds: onEveryFarm(role) ? [] : [farmId] };
  return {
    id: id(),
    accountId: id(),
    name: "Ada",
    email: "ada@farm.ng",
    ...fields,
    role,
    access,
    farmId,
    businessId,
  };
}

/** Makes the business and farm behind every actor so far, where they aren't there yet. */
export async function seatActors() {
  const db = mongoose.connection;
  if (db.readyState !== 1) return;
  for (const [farmId, businessId] of seats) {
    const b = new mongoose.Types.ObjectId(businessId);
    const f = new mongoose.Types.ObjectId(farmId);
    await db.collection("businesses").updateOne(
      { _id: b },
      {
        $setOnInsert: {
          name: "Fowlex Farms",
          slug: `test-${businessId}`,
          status: "active",
          countryCode: "NG",
          currency: "NGN",
          timezone: "Africa/Lagos",
          locale: "en-NG",
          deletedAt: null,
        },
      },
      { upsert: true },
    );
    await db
      .collection("farms")
      .updateOne(
        { _id: f },
        { $setOnInsert: { businessId: b, name: "Fowlex Farms", status: "active", deletedAt: null } },
        { upsert: true },
      );
  }
}

/**
 * The account and membership behind an actor, in the database, with their ids: for a test where
 * someone signs in, is named in a list, or is emailed. The account is found by email if it exists
 * (one person in two businesses). `password` sets one they can sign in with.
 */
export async function seatMember(
  who: CurrentUser,
  { password, status = "active" }: { password?: string; status?: "active" | "disabled" } = {},
) {
  await seatActors();
  const email = who.email.toLowerCase();
  const account =
    (await AccountModel.findOne({ email })) ??
    (await AccountModel.create({
      _id: who.accountId,
      email,
      name: who.name,
      passwordHash: password ? await hashPassword(password) : null,
    }));
  const member = await UserModel.create({
    _id: who.id,
    businessId: who.businessId,
    accountId: account._id,
    email,
    name: who.name,
    role: who.role,
    allFarms: who.access.allFarms,
    farmIds: who.access.farmIds,
    status,
  });
  return { account, member, actor: { ...who, accountId: String(account._id) } };
}

/**
 * Someone in a business, in the database: their account (found by email, so one person can be in
 * two businesses) and their membership, which is returned. Name the business, or a farm of it
 * (they then work on that farm, unless their role works on every farm or `allFarms` says so).
 * `password` gives them one to sign in with; `passwordHash` sets the hash outright.
 */
export async function makeMember(fields: {
  email: string;
  name: string;
  role: Role;
  farmId?: unknown;
  businessId?: unknown;
  status?: "active" | "disabled";
  password?: string;
  passwordHash?: string | null;
  allFarms?: boolean;
  farmIds?: unknown[];
  _id?: unknown;
  sessionVersion?: number;
  activitySeenAt?: Date | null;
  accountStatus?: "active" | "disabled";
}) {
  const { farmId, password, passwordHash, accountStatus, allFarms, farmIds, ...rest } = fields;
  const farm = farmId
    ? await mongoose.connection
        .collection("farms")
        .findOne({ _id: new mongoose.Types.ObjectId(String(farmId)) }, { projection: { businessId: 1 } })
    : null;
  const businessId = fields.businessId ?? farm?.businessId;
  if (!businessId) throw new Error("makeMember needs a business, or a farm of one.");
  const email = fields.email.toLowerCase();
  const every = allFarms ?? (farmIds ? false : onEveryFarm(fields.role) || (!farmId && fields.role !== "customer"));
  const account =
    (await AccountModel.findOne({ email })) ??
    (await AccountModel.create({
      email,
      name: fields.name,
      status: accountStatus ?? "active",
      passwordHash: passwordHash ?? (password ? await hashPassword(password) : null),
    }));
  return UserModel.create({
    ...rest,
    email,
    businessId,
    accountId: account._id,
    allFarms: every,
    farmIds: (every ? [] : (farmIds ?? (farmId && fields.role !== "customer" ? [farmId] : []))).map(
      (f) => new mongoose.Types.ObjectId(String(f)),
    ),
  });
}
