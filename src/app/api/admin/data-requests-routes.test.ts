import { strFromU8, unzipSync } from "fflate";
import mongoose, { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { GET as list, POST as handle } from "./data-requests/route";
import { fileNameOf, lagosTime } from "@/lib/admin/data-export";
import { EXPORTED_COLLECTIONS, NOT_EXPORTED } from "@/lib/admin/data-requests";
import type { AdminRole } from "@/lib/admin/permissions";
import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { createBatch } from "@/lib/batches/service";
import { DELETED_COLLECTIONS, KEPT_ON_DELETION } from "@/lib/billing/retention";
import { createCustomer } from "@/lib/customers/service";
import { createHouse } from "@/lib/houses/service";
import { quickSale } from "@/lib/sales/quick";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AdminAuditModel } from "@/models/admin-audit";
import { BusinessModel } from "@/models/business";
import { DataRequestModel } from "@/models/data-request";
import { makePlatformUser } from "@/test/admin";
import { actor, seatActors, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";

const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined) }),
  headers: async () => new Headers({ host: "admin.fowlex.com" }),
}));

setupTestDb();
process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
beforeEach(() => jar.clear());

const post = (body?: unknown) =>
  new Request("https://admin.fowlex.com/api/data-requests", {
    method: "POST",
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const read = (query = "") => new Request(`https://admin.fowlex.com/api/data-requests${query}`);
const db = () => mongoose.connection.db!;

/** The rows of a CSV as src/lib/csv.ts writes it (quoted fields, a byte-order mark, CRLF). */
function parseCsv(text: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  const src = text.replace(/^\uFEFF/, "");
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n") {
      row.push(field.replace(/\r$/, ""));
      rows.push(row);
      row = [];
      field = "";
    } else field += ch;
  }
  return rows;
}

async function signInAs(role: AdminRole) {
  const user = await makePlatformUser({
    role,
    email: `${role}-${new Types.ObjectId()}@fowlex.com`,
    name: "Sade Admin",
  });
  jar.set(
    ADMIN_COOKIE,
    await signAdminSession({
      adminId: user.id,
      sessionVersion: user.sessionVersion,
      authTime: Math.floor(Date.now() / 1000),
    }),
  );
}

/** A farm with a house, a batch, a customer and a sale on credit (an invoice), run by its owner. */
async function farm(name: string, email: string) {
  const { actor: owner } = await seatMember(actor({ role: "owner", name: "Owner", email }));
  await seatActors();
  await BusinessModel.updateOne({ _id: owner.businessId }, { name }).setOptions(ALL_BUSINESSES);
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 100,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    "2026-11-28",
  );
  await createCustomer(owner, { name: "The Grill", type: "lounge", phone: "08031234567" });
  await quickSale(
    owner,
    { birds: 10, pricing: "perBird", priceKobo: 700_000, paidBy: "later", phone: "0803 123 4567" },
    "2026-11-28",
  );
  // A record in every other collection a business keeps, so the export is checked across all of them.
  // (One where a collection holds one per business already; a unique key elsewhere keeps what's there.)
  const businessId = new Types.ObjectId(owner.businessId);
  for (const collection of [...DELETED_COLLECTIONS, ...KEPT_ON_DELETION]) {
    if (collection === "datarequests" || (await db().collection(collection).countDocuments({ businessId }))) continue;
    await db()
      .collection(collection)
      .insertOne({ businessId, marker: `${name} ${collection}`, tokenHash: "secret" })
      .catch((e: { code?: number }) => {
        if (e.code !== 11000) throw e;
      });
  }
  return owner;
}

describe("data requests (plan step 7.9)", () => {
  it("an export holds every record of that business and nothing of another's", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    const sunrise = await farm("Sunrise Farms", "chi@sunrise.ng");
    await signInAs("super_admin");

    const res = await handle(
      post({ kind: "export", businessId: harbour.businessId, requestedBy: "Ada, owner, by email" }),
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(res.headers.get("content-disposition")).toMatch(
      /^attachment; filename="fowlex-harbour-birds-\d{4}-\d\d-\d\d\.zip"$/,
    );
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const raw = strFromU8(zip["everything.json"]);
    const file = JSON.parse(raw) as {
      business: { _id: string; name: string };
      collections: Record<string, { businessId: string }[]>;
    };
    expect(file.business).toMatchObject({ _id: harbour.businessId, name: "Harbour Birds" });

    // Every collection: what the business has there is all in the file, and only it.
    const id = new Types.ObjectId(harbour.businessId);
    for (const { name } of await db().listCollections().toArray()) {
      const theirs = await db().collection(name).countDocuments({ businessId: id });
      if (!theirs) continue;
      if (NOT_EXPORTED.includes(name)) expect(file.collections[name], name).toBeUndefined();
      else expect(file.collections[name]?.length, name).toBe(theirs);
    }
    for (const [name, docs] of Object.entries(file.collections)) {
      expect(EXPORTED_COLLECTIONS, name).toContain(name);
      for (const doc of docs) expect(doc.businessId, name).toBe(harbour.businessId);
    }
    // Nothing of Sunrise's anywhere in it, and no secret.
    expect(raw).not.toContain(sunrise.businessId);
    expect(raw).not.toContain("Sunrise Farms");
    expect(raw).not.toContain("tokenHash");
    expect(file.collections.houses).toHaveLength(1);
    expect(file.collections.invoices).toHaveLength(1);

    // The spreadsheets owners open: one per kind of record, every row Harbour's, nothing of Sunrise's.
    const names = Object.keys(zip).sort();
    expect(names).toEqual(
      ["README.txt", "business.csv", "everything.json", ...Object.keys(file.collections).map(fileNameOf)].sort(),
    );
    for (const [name, bytes] of Object.entries(zip)) {
      const text = strFromU8(bytes);
      expect(text, name).not.toContain(sunrise.businessId);
      expect(text, name).not.toContain("secret");
      if (!name.endsWith(".csv")) continue;
      const [head, ...rows] = parseCsv(text);
      const column = head.indexOf(name === "business.csv" ? "ID" : "Business ID");
      expect(column, name).toBeGreaterThanOrEqual(0);
      expect(rows.length, name).toBeGreaterThan(0);
      for (const row of rows) expect(row[column], name).toBe(harbour.businessId);
    }
    // Plain headings, naira as naira, Lagos dates.
    const [invoiceHead, invoice] = parseCsv(strFromU8(zip["invoices.csv"]));
    const total = invoiceHead.indexOf("Total (₦)");
    expect(total).toBeGreaterThanOrEqual(0);
    expect(Number(invoice[total])).toBe(70_000);
    const created = invoice[invoiceHead.indexOf("Created at")];
    expect(created).toMatch(/^\d{4}-\d\d-\d\d \d\d:\d\d$/);
    const doc = file.collections.invoices[0] as unknown as { createdAt: string };
    expect(created).toBe(lagosTime(doc.createdAt));
    expect(strFromU8(zip["README.txt"])).toContain("invoices.csv: 1 record");

    // Recorded, with who asked and how many records, and audited.
    const { rows: requests } = await (await list(read())).json();
    expect(requests).toEqual([
      expect.objectContaining({
        kind: "export",
        businessName: "Harbour Birds",
        requestedBy: "Ada, owner, by email",
        byName: "Sade Admin",
        records: Object.values(file.collections).reduce((n, d) => n + d.length, 0),
        deletion: null,
      }),
    ]);
    expect(await AdminAuditModel.countDocuments({ action: "data.export", kind: "export" })).toBe(1);
  });

  it("exports or holds back every collection a business keeps, by name", () => {
    const owned = [...DELETED_COLLECTIONS, ...KEPT_ON_DELETION].sort();
    expect([...EXPORTED_COLLECTIONS, ...NOT_EXPORTED].sort()).toEqual(owned);
    expect(KEPT_ON_DELETION).toContain("datarequests");
  });

  it("schedules a deletion on request, recorded with who asked, and only once", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    await signInAs("super_admin");
    const ask = {
      kind: "deletion",
      businessId: harbour.businessId,
      requestedBy: "Ada, owner, by phone",
      reason: "She is closing the farm for good",
    };
    const wrongName = await handle(post({ ...ask, confirmName: "Harbour" }));
    expect((await wrongName.json()).error.field).toBe("confirmName");
    expect((await handle(post({ ...ask, reason: "short", confirmName: "Harbour Birds" }))).status).toBe(400);
    const res = await handle(post({ ...ask, confirmName: "Harbour Birds" }));
    expect(res.status).toBe(201);
    expect((await res.json()).status).toBe("scheduled");
    expect((await handle(post({ ...ask, confirmName: "Harbour Birds" }))).status).toBe(409);
    expect(await DataRequestModel.countDocuments({ kind: "deletion" })).toBe(1);

    const { rows: requests } = await (await list(read())).json();
    expect(requests[0]).toMatchObject({
      kind: "deletion",
      requestedBy: "Ada, owner, by phone",
      note: "She is closing the farm for good",
      records: null,
      deletion: { status: "scheduled" },
    });
    // The business since deleted: the request still reads with its name then.
    await BusinessModel.deleteOne({ _id: harbour.businessId }).setOptions(ALL_BUSINESSES);
    expect((await (await list(read())).json()).rows[0].businessName).toBe("Harbour Birds");

    // A note of its own is kept beside the reason.
    const sunrise = await farm("Sunrise Farms", "chi@sunrise.ng");
    await handle(
      post({ ...ask, businessId: sunrise.businessId, confirmName: "Sunrise Farms", note: "Asked twice in writing" }),
    );
    expect((await (await list(read())).json()).rows[0]).toMatchObject({
      businessName: "Sunrise Farms",
      note: "Asked twice in writing",
    });
  });

  it("pages the requests newest first, by kind, with counts", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    await signInAs("super_admin");
    const base = Date.parse("2026-12-01T09:00:00Z");
    await DataRequestModel.insertMany(
      ["export", "deletion", "export"].map((kind, i) => ({
        businessId: harbour.businessId,
        businessName: "Then",
        kind,
        requestedBy: `Ask ${i}`,
        at: new Date(base + i * 60_000),
      })),
    );
    const first = await (await list(read("?size=2"))).json();
    expect(first).toMatchObject({ total: 3, page: 1, size: 2, counts: { all: 3, export: 2, deletion: 1 } });
    expect(first.rows.map((r: { requestedBy: string }) => r.requestedBy)).toEqual(["Ask 2", "Ask 1"]);
    // The business's name now.
    expect(first.rows[0].businessName).toBe("Harbour Birds");
    const exports = await (await list(read("?kind=export&page=2&size=1"))).json();
    expect(exports).toMatchObject({ total: 2, page: 2, rows: [{ requestedBy: "Ask 0" }] });
    expect((await (await list(read("?kind=nope"))).json()).total).toBe(3);
    expect((await list(read("?page=x"))).status).toBe(400);
  });

  it("opens the first page of 10,000 requests in under a second", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    await signInAs("super_admin");
    const base = Date.now() - 10_000 * 60_000;
    await DataRequestModel.collection.insertMany(
      Array.from({ length: 10_000 }, (_, i) => ({
        businessId: new mongoose.Types.ObjectId(harbour.businessId),
        businessName: "Harbour Birds",
        kind: i % 4 ? "export" : "deletion",
        requestedBy: "Ada, by email",
        note: "",
        byName: "Sade",
        at: new Date(base + i * 60_000),
        records: { invoices: 3 },
        deletionId: null,
      })),
    );
    await DataRequestModel.syncIndexes();
    const started = performance.now();
    const page = await (await list(read())).json();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(page).toMatchObject({ total: 10_000, size: 50, counts: { export: 7_500, deletion: 2_500 } });
    expect(page.rows).toHaveLength(50);
  }, 60_000);

  it("checks what's asked", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    await signInAs("super_admin");
    expect((await handle(post({ kind: "export", businessId: harbour.businessId, requestedBy: "A" }))).status).toBe(400);
    expect((await handle(post({ kind: "export", businessId: "nope", requestedBy: "Ada, by email" }))).status).toBe(404);
    expect(
      (await handle(post({ kind: "export", businessId: String(new Types.ObjectId()), requestedBy: "Ada, by email" })))
        .status,
    ).toBe(404);
    const unknown = await handle(post({ kind: "copy" }));
    expect((await unknown.json()).error.field).toBe("kind");
    expect((await handle(post())).status).toBe(400);
    // A name with nothing to make a file name of.
    await BusinessModel.updateOne({ _id: harbour.businessId }, { name: "★★★" }).setOptions(ALL_BUSINESSES);
    const odd = await handle(
      post({
        kind: "export",
        businessId: harbour.businessId,
        requestedBy: "Ada, by email",
        note: "for her accountant",
      }),
    );
    expect(odd.headers.get("content-disposition")).toContain('filename="fowlex-business-');
  });

  it("is super admin's: support and the rest can't export, delete or read the requests", async () => {
    const harbour = await farm("Harbour Birds", "ada@harbour.ng");
    for (const role of ["support", "billing", "treasury", "sales", "read_only"] as const) {
      await signInAs(role);
      expect((await list(read())).status).toBe(403);
      expect(
        (await handle(post({ kind: "export", businessId: harbour.businessId, requestedBy: "Ada, by email" }))).status,
      ).toBe(403);
      expect((await handle(post({ kind: "deletion", businessId: harbour.businessId }))).status).toBe(403);
    }
    expect(await DataRequestModel.countDocuments({})).toBe(0);
  });
});
