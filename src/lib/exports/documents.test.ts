import { unzipSync } from "fflate";
import { Types } from "mongoose";
import { afterEach, describe, expect, it, vi } from "vitest";

import { buildExport, readExport, requestExport, runExportJob } from "./service";
import { localUploads } from "@/lib/uploads";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { ExpenseModel } from "@/models/expense";
import { ExportJobModel } from "@/models/export-job";
import { actor, seatMember } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { makeFarm } from "@/test/farm";

const blob = vi.hoisted(() => ({
  put: vi.fn(async () => ({})),
  get: vi.fn(async (): Promise<unknown> => null),
}));
vi.mock("@vercel/blob", async (load) => ({ ...(await load<typeof import("@vercel/blob")>()), ...blob }));
const pdfs = vi.hoisted(() => ({ broken: false }));
vi.mock("@/lib/invoices/service", async (load) => {
  const real = await load<typeof import("@/lib/invoices/service")>();
  return {
    ...real,
    invoicePdf: async (...args: Parameters<typeof real.invoicePdf>) => {
      if (pdfs.broken) throw new Error("This PDF can't be made");
      return real.invoicePdf(...args);
    },
  };
});

setupTestDb();
afterEach(() => {
  vi.unstubAllEnvs();
  pdfs.broken = false;
  localUploads().clear();
});

const NOW = new Date("2026-11-27T10:00:00Z");

async function owner() {
  const f = await makeFarm({ name: "Fowlex Farms" });
  const user = actor({ farmId: String(f._id), businessId: String(f.businessId), email: "ada@farm.ng" });
  await seatMember(user);
  return user;
}

/** An expense with a receipt kept in the uploads store. */
async function withReceipt(businessId: string, number: string | undefined, id: string, type: string) {
  localUploads().set(id, { bytes: new Uint8Array([1, 2, 3]), type, name: "r", businessId });
  await ExpenseModel.collection.insertOne({
    businessId: new Types.ObjectId(businessId),
    farmId: null,
    ...(number && { number }),
    date: "2026-11-01",
    category: "Feed",
    amountKobo: 100,
    method: "cash",
    paymentStatus: "paid",
    approval: "approved",
    receipt: { url: `/api/uploads/${id}`, name: "r" },
    deletedAt: null,
  });
}

describe("the export's documents", () => {
  it("adds receipts (photos and PDFs, named by their expense), and skips a receipt that's gone", async () => {
    const user = await owner();
    await withReceipt(user.businessId, "EXP-1", "11111111-1111-1111-1111-111111111111", "image/jpeg");
    await withReceipt(user.businessId, "EXP-2", "22222222-2222-2222-2222-222222222222", "application/pdf");
    // One from before expense numbers: named for what it is.
    await withReceipt(user.businessId, undefined, "44444444-4444-4444-4444-444444444444", "image/webp");
    await withReceipt(user.businessId, "EXP-3", "33333333-3333-3333-3333-333333333333", "image/png");
    localUploads().delete("33333333-3333-3333-3333-333333333333");
    const { bytes } = await buildExport(user.businessId, NOW);
    const files = Object.keys(unzipSync(bytes)).filter((f) => f.startsWith("receipts/"));
    expect(files.sort()).toEqual(["receipts/EXP-1.jpg", "receipts/EXP-2.pdf", "receipts/Expense.webp"]);
  });

  it("skips a document that can't be made, and still makes the rest", async () => {
    const user = await owner();
    await BillingInvoiceModel.collection.insertOne({
      businessId: new Types.ObjectId(user.businessId),
      number: "FWX-1",
    });
    pdfs.broken = true;
    const { bytes } = await buildExport(user.businessId, NOW);
    expect(Object.keys(unzipSync(bytes)).some((f) => f.startsWith("pdfs/"))).toBe(true);
  });
});

describe("a big export, kept in the Blob store", () => {
  it("is kept privately in the store and read back from it, and runs out when the store no longer has it", async () => {
    vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_x");
    const user = await owner();
    const answer = await requestExport(user, NOW, { inlineDocuments: 0 });
    if (answer.kind !== "queued") throw new Error("expected queued");
    expect(await runExportJob(answer.id, "https://app.fowlex.com", NOW)).toBe("done");
    expect(blob.put).toHaveBeenCalledWith(
      `exports/${user.businessId}/${answer.id}.zip`,
      expect.any(Buffer),
      expect.objectContaining({ access: "private" }),
    );
    blob.get.mockResolvedValueOnce({ statusCode: 200, stream: "the zip" });
    expect(await readExport(user, answer.id, NOW)).toMatchObject({ body: "the zip" });
    blob.get.mockResolvedValueOnce(null);
    await expect(readExport(user, answer.id, NOW)).rejects.toMatchObject({ status: 410 });
    vi.unstubAllEnvs();
    await expect(readExport(user, answer.id, NOW)).rejects.toMatchObject({ status: 410 });
    expect((await ExportJobModel.findById(answer.id).lean())?.status).toBe("done");
  });
});
