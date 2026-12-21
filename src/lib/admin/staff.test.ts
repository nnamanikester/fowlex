import { describe, expect, it } from "vitest";

import { type AdminUser, setAdmin, withAdminContext } from "./context";
import { checkAdminPassword } from "./service";
import { changeRole, inviteStaff, listStaff, resetAuthenticator, setStatus } from "./staff";
import { PasskeyModel } from "@/models/passkey";
import { AdminAuditModel } from "@/models/admin-audit";
import { PlatformUserModel } from "@/models/platform-user";
import { makePlatformUser } from "@/test/admin";
import { setupTestDb } from "@/test/db";

setupTestDb();

/** Runs `fn` as a console request from `user`. */
async function as<T>(user: { id: string; name: string; email: string; role: string }, fn: () => Promise<T>) {
  return withAdminContext({ ip: "102.89.1.7", userAgent: "test" }, async () => {
    setAdmin(user as AdminUser);
    return fn();
  });
}
const reload = (id: string) => PlatformUserModel.findById(id).select("+totpSecret +recoveryCodeHashes");

describe("adding staff", () => {
  it("makes someone with a one-time password to change, and logs it", async () => {
    const ada = await makePlatformUser();
    const made = await as(ada, () => inviteStaff({ name: " Bo Bello ", email: " BO@fowlex.com ", role: "support" }));
    expect(made.password).toHaveLength(16);
    const bo = (await reload(made.id))!;
    expect(bo).toMatchObject({ name: "Bo Bello", email: "bo@fowlex.com", role: "support", mustChangePassword: true });
    expect(bo.totpEnabledAt).toBeNull();
    expect(await checkAdminPassword("bo@fowlex.com", made.password)).toMatchObject({ ok: true, stage: "enrol" });
    const [row] = await AdminAuditModel.find().lean();
    expect(row).toMatchObject({
      action: "staff.manage",
      kind: "invite",
      adminEmail: "ada@fowlex.com",
      after: { id: made.id, name: "Bo Bello", email: "bo@fowlex.com", role: "support" },
    });
    expect(JSON.stringify(row)).not.toContain(made.password);
  });

  it("refuses a taken email and anything missing", async () => {
    const ada = await makePlatformUser();
    await expect(
      as(ada, () => inviteStaff({ name: "Ada", email: "ada@fowlex.com", role: "sales" })),
    ).rejects.toMatchObject({
      status: 409,
      field: "email",
    });
    await expect(as(ada, () => inviteStaff({ name: "", email: "x@fowlex.com", role: "sales" }))).rejects.toMatchObject({
      field: "name",
    });
    await expect(as(ada, () => inviteStaff({ name: "X", email: "not-an-email", role: "sales" }))).rejects.toMatchObject(
      { field: "email" },
    );
    await expect(as(ada, () => inviteStaff({ name: "X", email: "x@fowlex.com", role: "owner" }))).rejects.toMatchObject(
      { field: "role" },
    );
  });

  it("is only for roles that manage staff", async () => {
    const sup = await makePlatformUser({ role: "support" });
    await expect(as(sup, () => inviteStaff({ name: "X", email: "x@fowlex.com", role: "sales" }))).rejects.toMatchObject(
      {
        status: 403,
      },
    );
    expect(await PlatformUserModel.countDocuments()).toBe(1);
  });
});

describe("the last active super admin", () => {
  it("can't be demoted or turned off, not even by themselves", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com", role: "support" });
    await expect(as(ada, () => changeRole(ada.id, "read_only"))).rejects.toMatchObject({
      status: 409,
      code: "last_super_admin",
    });
    await expect(as(ada, () => setStatus(ada.id, "disabled"))).rejects.toMatchObject({ code: "last_super_admin" });
    expect((await reload(ada.id))!).toMatchObject({ role: "super_admin", status: "active" });
    expect(await AdminAuditModel.countDocuments()).toBe(0);

    // With a second super admin, the first can step down.
    await as(ada, () => changeRole(bo.id, "super_admin"));
    await as(ada, () => changeRole(ada.id, "read_only"));
    expect((await reload(ada.id))!.role).toBe("read_only");
    // And now Bo is the last one.
    const boNow = { id: bo.id, name: bo.name, email: bo.email, role: "super_admin" };
    await expect(as(boNow, () => setStatus(bo.id, "disabled"))).rejects.toMatchObject({ code: "last_super_admin" });
  });

  it("isn't counted when turned off", async () => {
    const ada = await makePlatformUser();
    await makePlatformUser({ email: "off@fowlex.com", status: "disabled" });
    await expect(as(ada, () => setStatus(ada.id, "disabled"))).rejects.toMatchObject({ code: "last_super_admin" });
  });

  it("survives two super admins stepping down at once", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com" });
    const results = await Promise.allSettled([
      as(ada, () => changeRole(ada.id, "read_only")),
      as(bo, () => changeRole(bo.id, "read_only")),
    ]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await PlatformUserModel.countDocuments({ role: "super_admin", status: "active" })).toBe(1);
  });
});

describe("changing staff", () => {
  it("changes a role, logging before and after", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com", role: "support" });
    await as(ada, () => changeRole(bo.id, "billing"));
    await as(ada, () => changeRole(bo.id, "billing")); // No change, nothing logged.
    expect((await reload(bo.id))!.role).toBe("billing");
    const rows = await AdminAuditModel.find().lean();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "role", before: { role: "support" }, after: { role: "billing" } });
    await expect(as(ada, () => changeRole(bo.id, "owner"))).rejects.toMatchObject({ status: 400 });
  });

  it("turns someone off (ending their sessions) and back on", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com", role: "sales" });
    await as(ada, () => setStatus(bo.id, "disabled"));
    expect((await reload(bo.id))!).toMatchObject({ status: "disabled", sessionVersion: 1 });
    await as(ada, () => setStatus(bo.id, "active"));
    expect((await reload(bo.id))!).toMatchObject({ status: "active", sessionVersion: 1 });
    expect((await AdminAuditModel.find().lean()).map((r) => r.kind)).toEqual(["turn_off", "turn_on"]);
    await expect(as(ada, () => setStatus(bo.id, "paused"))).rejects.toMatchObject({ status: 400 });
  });

  it("resets an authenticator and passkeys, with a reason: sessions end, codes go, set up again at next sign-in", async () => {
    const ada = await makePlatformUser();
    const bo = await makePlatformUser({ email: "bo@fowlex.com", role: "sales" });
    await PasskeyModel.create({
      ownerType: "platform",
      ownerId: bo.id,
      credentialId: "bo-key",
      publicKey: Buffer.from("x"),
      name: "Bo's phone",
      rpId: "admin.fowlex.com",
    });
    await expect(as(ada, () => resetAuthenticator(bo.id))).rejects.toMatchObject({ code: "reason_required" });
    await as(ada, () => resetAuthenticator(bo.id, "Lost his phone on the bus"));
    expect(await PasskeyModel.countDocuments()).toBe(0);
    const after = (await reload(bo.id))!;
    expect(after).toMatchObject({ totpSecret: null, totpEnabledAt: null, totpLastStep: -1, sessionVersion: 1 });
    expect(after.recoveryCodeHashes).toEqual([]);
    expect(await checkAdminPassword("bo@fowlex.com", "a-long-staff-password")).toMatchObject({ stage: "enrol" });
    expect(await AdminAuditModel.findOne().lean()).toMatchObject({
      kind: "reset_authenticator",
      reason: "Lost his phone on the bus",
      before: { enrolled: true, passkeys: 1 },
      after: { enrolled: false, passkeys: 0 },
    });
  });

  it("answers 404 for someone who isn't on the staff", async () => {
    const ada = await makePlatformUser();
    await expect(as(ada, () => changeRole("6750a1b2c3d4e5f6a7b8c9d0", "sales"))).rejects.toMatchObject({ status: 404 });
    await expect(as(ada, () => resetAuthenticator("nope", "Lost his phone on the bus"))).rejects.toMatchObject({
      status: 404,
    });
  });

  it("lists the staff, marking who's looking", async () => {
    const ada = await makePlatformUser();
    await makePlatformUser({ email: "bo@fowlex.com", role: "sales", enrolled: false, mustChangePassword: true });
    const list = (await as(ada, () => listStaff())).rows;
    expect(list.map((s) => [s.email, s.isYou, s.enrolled, s.invited])).toEqual([
      ["ada@fowlex.com", true, true, false],
      ["bo@fowlex.com", false, false, true],
    ]);
  });

  it("pages the staff, active first then by name, and searches name and email", async () => {
    const ada = await makePlatformUser();
    await makePlatformUser({ email: "cy@fowlex.com", name: "Cy Eze" });
    await makePlatformUser({ email: "bo@fowlex.com", name: "Bo Bello", status: "disabled" });
    const first = await as(ada, () => listStaff({ size: 2 }));
    expect(first).toMatchObject({ total: 3, page: 1, size: 2 });
    expect(first.rows.map((s) => s.name)).toEqual(["Ada Obi", "Cy Eze"]);
    const second = await as(ada, () => listStaff({ page: 2, size: 2 }));
    expect(second.rows.map((s) => s.name)).toEqual(["Bo Bello"]);
    expect((await as(ada, () => listStaff({ q: "EZE" }))).rows.map((s) => s.email)).toEqual(["cy@fowlex.com"]);
    expect((await as(ada, () => listStaff({ q: "bo@" }))).total).toBe(1);
    expect((await as(ada, () => listStaff({ q: "(" }))).total).toBe(0);
  });

  it("opens the first page of 10,000 staff in under a second", async () => {
    const ada = await makePlatformUser();
    await PlatformUserModel.collection.insertMany(
      Array.from({ length: 9_999 }, (_, i) => ({
        name: `Person ${String(i).padStart(5, "0")}`,
        email: `p${i}@fowlex.com`,
        role: "read_only",
        status: i % 3 ? "active" : "disabled",
        mustChangePassword: false,
        totpEnabledAt: null,
        lastLoginAt: null,
      })),
    );
    await PlatformUserModel.syncIndexes();
    const started = performance.now();
    const page = await as(ada, () => listStaff({}));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50 });
    expect(page.rows).toHaveLength(50);
  }, 60_000);
});
