import { describe, expect, it, vi } from "vitest";

import { GET as photo } from "./[id]/photo/route";
import { listTeam } from "@/lib/users/service";
import { AccountModel } from "@/models/account";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const session = vi.hoisted(() => ({ user: null as unknown }));
vi.mock("@/lib/auth/current-user", async (load) => ({
  ...(await load<typeof import("@/lib/auth/current-user")>()),
  getSessionUser: async () => session.user,
}));

setupTestDb();

const AT = new Date("2026-12-20T10:00:00Z");
const call = (id: string) =>
  photo(new Request(`https://app.fowlex.com/api/users/${id}/photo`), { params: Promise.resolve({ id }) });

describe("a teammate's photo", () => {
  it("is in the team list and served to the business, never to another", async () => {
    const ada = actor({ role: "owner" });
    const bola = actor({ farmId: ada.farmId, role: "staff", name: "Bola", email: "bola@farm.ng" });
    await seatMember(ada);
    const { account } = await seatMember(bola);
    await AccountModel.updateOne(
      { _id: account._id },
      { photo: Buffer.from([1, 2]), photoType: "image/webp", photoAt: AT },
    );

    session.user = ada;
    const team = await listTeam(ada);
    expect(team.users.find((u) => u.id === bola.id)?.photo).toBe(`/api/users/${bola.id}/photo?v=${AT.getTime()}`);
    expect(team.users.find((u) => u.id === ada.id)?.photo).toBeNull();

    const served = await call(bola.id);
    expect(served.headers.get("Content-Type")).toBe("image/webp");
    expect((await call(ada.id)).status).toBe(404);
    expect((await call("nope")).status).toBe(404);

    // Someone in another business can't see it.
    const stranger = actor({ role: "owner", email: "x@other.ng" });
    await seatMember(stranger);
    session.user = stranger;
    expect((await call(bola.id)).status).toBe(404);
  });
});
