import { strFromU8, unzipSync } from "fflate";
import { Types } from "mongoose";
import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  buildExport,
  EXPORT_DAYS,
  exportSize,
  readExport,
  requestExport,
  runExportJob,
  runWaitingExports,
} from "./service";
import { createBatch, listBatches } from "@/lib/batches/service";
import { createCustomer, deleteCustomer, listCustomers } from "@/lib/customers/service";
import { outbox } from "@/lib/email";
import { createHouse } from "@/lib/houses/service";
import { createInvoice, listInvoices } from "@/lib/invoices/service";
import { createOrder, deliverOrder, listOrders } from "@/lib/sales/service";
import { AuditLogModel } from "@/models/audit-log";
import { ExportJobModel } from "@/models/export-job";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

setupTestDb();
beforeEach(() => {
  outbox().length = 0;
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});

const TODAY = "2026-11-27";
const NOW = new Date("2026-11-27T10:00:00Z");

async function farm() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const owner = actor({ farmId: String(f._id), businessId: String(f.businessId), email: "ada@farm.ng" });
  await seatMember(owner);
  const house = await createHouse(owner, { name: "House 1", capacity: 5000 });
  const { batch } = await createBatch(
    owner,
    {
      houseId: house.id,
      placedOn: "2026-10-15",
      breed: "Ross 308",
      delivered: 1000,
      pricePerChickKobo: 85_000,
      targetSellAgeDays: 42,
      targetWeightGrams: 2200,
    },
    { confirm: true },
    TODAY,
  );
  // A name that would run as a formula, and one with a comma and quotes.
  const sneaky = await createCustomer(owner, { name: '=HYPERLINK("http://x")', type: "individual" });
  const grill = await createCustomer(owner, { name: 'The "Grill", Ikeja', type: "lounge", termsDays: 14 });
  const gone = await createCustomer(owner, { name: "Gone Customer", type: "individual" });
  await deleteCustomer(owner, gone.id);
  const order = await createOrder(owner, {
    customerId: grill.id,
    deliveryDate: TODAY,
    lines: [{ batchId: batch.id, birds: 100, weightGrams: 0, priceKobo: 850_000, pricing: "perBird" }],
    deliveryKobo: 0,
  });
  const delivered = await deliverOrder(owner, order.id, {}, order.version, TODAY);
  await createInvoice(owner, { orderIds: [delivered.id] }, TODAY);
  return { owner, batch, sneaky, grill };
}

const rowsOf = (csv: string) => csv.split("\r\n").filter(Boolean).length - 1;

describe("the export's zip", () => {
  it("opens in Excel: a BOM, every field quoted, formulas neutralised, and a zip that unzips", async () => {
    const { owner } = await farm();
    const { bytes, filename } = await buildExport(owner.businessId, NOW);
    expect(filename).toBe("Fowlex Farms export 2026-11-27.zip");
    const files = unzipSync(bytes);
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining(["README.txt", "business.csv", "customers.csv", "invoices.csv", "everything.json"]),
    );
    const customers = strFromU8(files["customers.csv"]);
    expect([...files["customers.csv"].slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(customers).toContain(`"'=HYPERLINK(""http://x"")"`);
    expect(customers).toContain('"The ""Grill"", Ikeja"');
    // The invoice's PDF, the customer's statement and the wallet statement are in it.
    const pdfs = Object.keys(files).filter((f) => f.startsWith("pdfs/"));
    expect(pdfs.some((f) => f.startsWith("pdfs/invoices/Invoice "))).toBe(true);
    expect(pdfs.some((f) => f.startsWith("pdfs/statements/Statement "))).toBe(true);
    for (const f of pdfs) expect(strFromU8(files[f].slice(0, 5))).toBe("%PDF-");
    expect(strFromU8(files["README.txt"])).toMatch(/Documents \(PDFs/);
  });

  it("has each table's rows as the app lists them: deleted records left out", async () => {
    const { owner, batch } = await farm();
    const files = unzipSync((await buildExport(owner.businessId, NOW)).bytes);
    expect(rowsOf(strFromU8(files["customers.csv"]))).toBe((await listCustomers(owner.businessId)).length);
    expect(strFromU8(files["customers.csv"])).not.toContain("Gone Customer");
    expect(rowsOf(strFromU8(files["invoices.csv"]))).toBe(
      (await listInvoices(owner.businessId, { today: TODAY })).length,
    );
    expect(rowsOf(strFromU8(files["sales-orders.csv"]))).toBe((await listOrders(owner.businessId)).length);
    expect(rowsOf(strFromU8(files["batches.csv"]))).toBe((await listBatches(owner.farmId, TODAY)).length);
    expect(batch.id).toBeTruthy();
  });

  it("counts what it would hold", async () => {
    const { owner } = await farm();
    const size = await exportSize(owner.businessId);
    expect(size.records).toBeGreaterThan(5);
    // One invoice, one statement, the wallet statement.
    expect(size.documents).toBe(3);
  });
});

describe("asking for the export", () => {
  it("gives a small business its zip at once, logs it, and allows three an hour", async () => {
    const { owner } = await farm();
    const answer = await requestExport(owner, NOW);
    expect(answer.kind).toBe("file");
    expect(await AuditLogModel.exists({ businessId: owner.businessId, event: "data_exported" })).toBeTruthy();
    await requestExport(owner, NOW);
    await requestExport(owner, NOW);
    await expect(requestExport(owner, NOW)).rejects.toMatchObject({ status: 429, code: "rate_limited" });
  });

  it("builds a big one in the background, emails a link, and keeps it for its owner until it runs out", async () => {
    const { owner } = await farm();
    const answer = await requestExport(owner, NOW, { inlineDocuments: 0 });
    expect(answer).toMatchObject({ kind: "queued", email: "ada@farm.ng" });
    if (answer.kind !== "queued") throw new Error("expected queued");
    await expect(readExport(owner, answer.id, NOW)).rejects.toMatchObject({ status: 409 });

    expect(await runExportJob(answer.id, "https://app.fowlex.com", NOW)).toBe("done");
    // Run twice at once (or again), it's built once.
    expect(await runExportJob(answer.id, "https://app.fowlex.com", NOW)).toBeNull();
    const mail = outbox().findLast((m) => m.to === "ada@farm.ng")!;
    expect(mail.subject).toBe("Your Fowlex export is ready");
    expect(mail.text).toContain(`https://app.fowlex.com/api/settings/export/${answer.id}`);

    const { body } = await readExport(owner, answer.id, NOW);
    expect(Object.keys(unzipSync(body as Uint8Array))).toContain("customers.csv");
    // Someone else in the business can't use the link; nor can anyone after it runs out.
    await expect(readExport({ ...owner, id: "000000000000000000000000" }, answer.id, NOW)).rejects.toMatchObject({
      status: 404,
    });
    await expect(readExport(owner, "nope", NOW)).rejects.toMatchObject({ status: 404 });
    const later = new Date(NOW.getTime() + EXPORT_DAYS * 86_400_000 + 1000);
    await expect(readExport(owner, answer.id, later)).rejects.toMatchObject({ status: 410 });
  });

  it("is picked up by the daily pass when its background run never came, and a failure is kept", async () => {
    const { owner } = await farm();
    const answer = await requestExport(owner, NOW, { inlineDocuments: 0 });
    if (answer.kind !== "queued") throw new Error("expected queued");
    await ExportJobModel.collection.updateOne({ _id: new Types.ObjectId(answer.id) }, { $set: { createdAt: NOW } });
    // Too new for the pass yet.
    expect(await runWaitingExports("https://app.fowlex.com", NOW)).toBe(0);
    expect(await runWaitingExports("https://app.fowlex.com", new Date(NOW.getTime() + 10 * 60_000))).toBe(1);
    expect((await ExportJobModel.findById(answer.id).lean())?.status).toBe("done");

    const broken = await ExportJobModel.collection.insertOne({
      businessId: new Types.ObjectId(),
      userId: new Types.ObjectId(owner.id),
      email: "x@y.ng",
      status: "queued",
      createdAt: NOW,
      deletedAt: null,
    });
    expect(await runExportJob(String(broken.insertedId), "https://app.fowlex.com", NOW)).toBe("failed");
    expect(
      (await ExportJobModel.findById(broken.insertedId).setOptions({ allBusinesses: true }).lean())?.error,
    ).toMatch(/business/i);
  });
});
