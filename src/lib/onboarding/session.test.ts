import { describe, expect, it, vi } from "vitest";

import { requestOrigin } from "./session";
import { signupAccount } from "./signup";
import { AccountModel } from "@/models/account";
import { setupTestDb } from "@/test/db";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined }),
  headers: async () => new Headers(),
}));

setupTestDb();

describe("where a sign-up comes from", () => {
  it("keeps the first forwarded address, else the real one, else nothing", () => {
    const at = (headers: Record<string, string>) => requestOrigin(new Request("https://app.fowlex.com/x", { headers }));
    expect(at({ "x-forwarded-for": "1.2.3.4, 10.0.0.1", "user-agent": "Phone" })).toEqual({
      origin: "https://app.fowlex.com",
      ip: "1.2.3.4",
      userAgent: "Phone",
    });
    expect(at({ "x-real-ip": "5.6.7.8" })).toMatchObject({ ip: "5.6.7.8", userAgent: "" });
    expect(at({})).toMatchObject({ ip: "" });
  });
});

describe("the account a sign-up cookie names", () => {
  it("is found only while active and on the cookie's session version", async () => {
    const account = await AccountModel.create({ email: "ada@gmail.com", name: "Ada", emailConfirmedAt: null });
    const id = String(account._id);
    expect(await signupAccount(null)).toBeNull();
    expect(await signupAccount({ accountId: "nope", sessionVersion: 0 })).toBeNull();
    expect(String((await signupAccount({ accountId: id, sessionVersion: 0 }))!._id)).toBe(id);
    expect(await signupAccount({ accountId: id, sessionVersion: 1 })).toBeNull();
    await AccountModel.updateOne({ _id: id }, { status: "disabled" });
    expect(await signupAccount({ accountId: id, sessionVersion: 0 })).toBeNull();
  });
});
