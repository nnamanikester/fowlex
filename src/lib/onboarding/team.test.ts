import { beforeEach, describe, expect, it, vi } from "vitest";

import { confirmByCode } from "./email";
import { saveSetup, setupView } from "./setup";
import { makeBusiness, saveSignup, signUp } from "./signup";
import type { CurrentUser } from "@/lib/auth/current-user";
import { outbox } from "@/lib/email";
import { inBusiness } from "@/lib/tenancy/context";
import { acceptInvite, inviteUser } from "@/lib/users/service";
import { InviteModel } from "@/models/invite";
import { UserModel } from "@/models/user";
import { setupTestDb } from "@/test/db";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.spyOn(console, "info").mockImplementation(() => undefined);
});

const ORIGIN = "https://app.fowlex.com";
const refusal = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: { status: number; code: string }) => ({ status: e.status, code: e.code }),
  );
const tokenFor = (email: string) =>
  new URL(/https?:\/\/\S*\/auth\/invite\S*/.exec(outbox().findLast((m) => m.to === email)!.text)![0]).searchParams.get(
    "token",
  )!;

async function adaSettingUp({ confirm = true } = {}) {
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
  await step("farm", { name: "Ikorodu farm" });
  return { owner, step };
}

describe("inviting the team in setup", () => {
  it("an invite sent during setup works the same as one from Settings", async () => {
    const { owner, step } = await adaSettingUp();
    const { view } = await step("invite", { email: "Musa@Gmail.com", role: "manager", next: "team" });
    expect(view.team.invites).toEqual([{ email: "musa@gmail.com", role: "manager" }]);
    // The same invite from Settings → Users (what its route calls).
    await inBusiness(owner.businessId, () => inviteUser(owner, { email: "bisi@gmail.com", role: "manager" }, ORIGIN));

    const pick = (i: { role: string; allFarms: boolean; farmIds: unknown[]; createdBy: unknown }) => ({
      role: i.role,
      allFarms: i.allFarms,
      farmIds: i.farmIds,
      createdBy: String(i.createdBy),
    });
    const [fromSetup, fromSettings] = await Promise.all([
      InviteModel.findOne({ businessId: owner.businessId, email: "musa@gmail.com" }).lean(),
      InviteModel.findOne({ businessId: owner.businessId, email: "bisi@gmail.com" }).lean(),
    ]);
    expect(pick(fromSetup!)).toEqual(pick(fromSettings!));
    const mail = (to: string) => outbox().findLast((m) => m.to === to)!;
    expect(mail("musa@gmail.com").subject).toBe(mail("bisi@gmail.com").subject);

    // Musa follows the link and joins as a manager on every farm.
    await expect(
      acceptInvite(tokenFor("musa@gmail.com"), { name: "Musa Bello", password: "musa-password-1" }),
    ).resolves.toMatchObject({ ok: true });
    expect(await UserModel.findOne({ businessId: owner.businessId, email: "musa@gmail.com" }).lean()).toMatchObject({
      role: "manager",
      allFarms: true,
    });
    expect((await inBusiness(owner.businessId, () => setupView(owner))).team).toMatchObject({
      invites: [{ email: "bisi@gmail.com", role: "manager" }],
      joined: [{ name: "Musa Bello", role: "manager" }],
    });
  });

  it("can be skipped, and asks for a confirmed email and a real role", async () => {
    const { step } = await adaSettingUp({ confirm: false });
    expect(await refusal(step("invite", { email: "musa@gmail.com", role: "manager" }))).toMatchObject({
      code: "email_unconfirmed",
    });
    expect(await refusal(step("invite", { email: "musa@gmail.com", role: "customer" }))).toMatchObject({
      code: "invalid_role",
    });
    const { view } = await step("skip", { screen: "team", next: "done" });
    expect(view.skipped).toContain("team");
  });
});
