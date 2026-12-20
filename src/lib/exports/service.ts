import "server-only";

import { get, put } from "@vercel/blob";
import { Types } from "mongoose";

import { type ExportFile, exportZip } from "@/lib/admin/data-export";
import { businessExport } from "@/lib/admin/data-requests";
import { logEvent } from "@/lib/audit/events";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { invoicePdfOf } from "@/lib/billing/invoices";
import { today as lagosToday } from "@/lib/dates";
import { connectDb } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { exportReady } from "@/lib/emails/templates";
import { invoicePdf } from "@/lib/invoices/service";
import { payslipPdf } from "@/lib/payroll/payslips";
import { limit, RULES } from "@/lib/rate-limit";
import { statementPdf } from "@/lib/statements/service";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { localUploads, readUpload } from "@/lib/uploads";
import { walletStatementPdf } from "@/lib/wallets/statement";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BusinessModel } from "@/models/business";
import { CustomerModel } from "@/models/customer";
import { ExpenseModel } from "@/models/expense";
import { ExportJobModel } from "@/models/export-job";
import { InvoiceModel } from "@/models/invoice";
import { PayrollRunModel } from "@/models/payroll-run";

/**
 * "Export everything" (plan step 8.5): an owner downloads all their business keeps on Fowlex, any
 * time, read-only or not. One .zip: a spreadsheet (CSV, opens in Excel) per kind of record, as the
 * app lists them (deleted records left out), from the 7.9 export (src/lib/admin/data-export.ts);
 * the PDFs (each invoice, each customer's statement, each month's payslips, Fowlex's invoices to
 * them, the wallet statement) and the receipts they attached.
 *
 * A small business gets it at once. A big one (more than INLINE_PDFS documents or INLINE_RECORDS
 * records: too much for one request) is built in the background and emailed as a link that works
 * for EXPORT_DAYS, to the owner who asked, signed in.
 */
export const INLINE_PDFS = 40;
export const INLINE_RECORDS = 20_000;
export const EXPORT_DAYS = 7;
/** A job left running this long has stopped (the function timed out): the daily pass runs it again. */
const STUCK_MINUTES = 30;

type Docs = {
  invoices: Types.ObjectId[];
  statements: Types.ObjectId[];
  runs: Types.ObjectId[];
  fowlex: Types.ObjectId[];
};

/** Every document the export prints, by kind. */
async function documentsOf(businessId: string): Promise<Docs & { receipts: number }> {
  await connectDb();
  const id = new Types.ObjectId(businessId);
  const [invoices, statements, runs, fowlex, receipts] = await Promise.all([
    InvoiceModel.find({ businessId: id }, { _id: 1 }).setOptions(ALL_BUSINESSES).lean(),
    InvoiceModel.distinct("customerId", { businessId: id }).setOptions(ALL_BUSINESSES),
    PayrollRunModel.find({ businessId: id, status: "approved" }, { _id: 1 }).setOptions(ALL_BUSINESSES).lean(),
    BillingInvoiceModel.find({ businessId: id }, { _id: 1 }).setOptions(ALL_BUSINESSES).lean(),
    ExpenseModel.countDocuments({ businessId: id, receipt: { $ne: null } }).setOptions(ALL_BUSINESSES),
  ]);
  return {
    invoices: invoices.map((d) => d._id),
    statements: statements as Types.ObjectId[],
    runs: runs.map((d) => d._id),
    fowlex: fowlex.map((d) => d._id),
    receipts,
  };
}

/** How big the export is: its records, and the documents in it. */
export async function exportSize(businessId: string) {
  const [data, docs] = await Promise.all([
    businessExport(businessId, new Date(), { live: true }),
    documentsOf(businessId),
  ]);
  const records = Object.values(data.records).reduce((n, c) => n + c, 0);
  const documents =
    docs.invoices.length + docs.statements.length + docs.runs.length + docs.fowlex.length + docs.receipts + 1;
  return { records, documents };
}

/** A name that isn't taken yet in the zip: "Invoice INV-1.pdf", then "Invoice INV-1 (2).pdf". */
function claim(files: Record<string, Uint8Array>, folder: string, name: string) {
  const clean = name.replace(/[/\\]/g, "-");
  let path = `${folder}/${clean}`;
  for (let n = 2; files[path]; n++) path = `${folder}/${clean.replace(/(\.\w+)?$/, ` (${n})$1`)}`;
  return path;
}

async function bytesOf(body: unknown): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return body;
  return new Uint8Array(await new Response(body as BodyInit).arrayBuffer());
}

/** The PDFs and attached receipts, by path in the zip. One that can't be made is skipped, not fatal. */
async function documentFiles(businessId: string, today: string) {
  const docs = await documentsOf(businessId);
  // Everything since the business began: statements from its first day.
  const business = await BusinessModel.findOne({ _id: businessId }, { createdAt: 1 }).setOptions(ALL_BUSINESSES).lean();
  const firstInvoice = await InvoiceModel.findOne({ businessId }, { issueDate: 1 })
    .setOptions(ALL_BUSINESSES)
    .sort({ issueDate: 1 })
    .lean<{ issueDate?: string }>();
  const from = [business?.createdAt ? lagosToday(business.createdAt) : today, firstInvoice?.issueDate ?? today, today]
    .filter(Boolean)
    .sort()[0];
  const files: Record<string, Uint8Array> = {};
  const add = async (folder: string, make: () => Promise<{ bytes: Uint8Array; filename: string }>) => {
    try {
      const { bytes, filename } = await make();
      files[claim(files, folder, filename)] = bytes;
    } catch (error) {
      console.error("[export] skipping a document", folder, error);
    }
  };
  for (const id of docs.invoices) await add("pdfs/invoices", () => invoicePdf(businessId, String(id), today));
  for (const id of docs.statements)
    await add("pdfs/statements", () => statementPdf(businessId, String(id), { from, to: today }, today));
  for (const id of docs.runs) await add("pdfs/payslips", () => payslipPdf(businessId, String(id)));
  for (const id of docs.fowlex) await add("pdfs/fowlex-invoices", () => invoicePdfOf(businessId, String(id)));
  await add("pdfs", () => walletStatementPdf(businessId, { from, to: today }, today));

  const withReceipts = await ExpenseModel.find({ businessId, receipt: { $ne: null } }, { number: 1, receipt: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean<{ number?: string; receipt: { url: string; name: string } }[]>();
  for (const e of withReceipts) {
    const id = e.receipt.url.split("/").at(-1) ?? "";
    const kept = await readUpload(businessId, id).catch(() => null);
    if (!kept) continue;
    const ext =
      kept.type === "application/pdf" ? ".pdf" : `.${(kept.type.split("/")[1] ?? "jpg").replace("jpeg", "jpg")}`;
    files[claim(files, "receipts", `${e.number ?? "Expense"}${ext}`)] = await bytesOf(kept.body);
  }
  return files;
}

/** The whole export, as a .zip, and the file name to save it as. */
export async function buildExport(businessId: string, now = new Date()) {
  const data = await businessExport(businessId, now, { live: true });
  const documents = await documentFiles(businessId, lagosToday(now));
  const bytes = exportZip(data.file as ExportFile, data.name, documents);
  const day = lagosToday(now);
  const safe = data.name.replace(/[^\w .-]/g, "").trim() || "Fowlex";
  return {
    bytes,
    filename: `${safe} export ${day}.zip`,
    records: data.records,
    documents: Object.keys(documents).length,
  };
}

const storeKey = (businessId: string, id: string) => `exports/${businessId}/${id}.zip`;

async function keep(key: string, businessId: string, bytes: Uint8Array) {
  if (process.env.BLOB_READ_WRITE_TOKEN)
    await put(key, Buffer.from(bytes), { access: "private", contentType: "application/zip", allowOverwrite: true });
  else localUploads().set(key, { bytes, type: "application/zip", name: "", businessId });
}

export type ExportAnswer =
  { kind: "file"; bytes: Uint8Array; filename: string } | { kind: "queued"; id: string; email: string };

/**
 * An owner asks for everything: three times an hour per business at most. Logged in the business's
 * audit trail. Small: the zip now. Big: queued, built in the background (`build`, which the caller
 * runs after answering) and emailed.
 */
export async function requestExport(
  user: CurrentUser,
  now = new Date(),
  { inlineDocuments = INLINE_PDFS, inlineRecords = INLINE_RECORDS } = {},
): Promise<ExportAnswer & { build?: () => Promise<void> }> {
  await limit(RULES.exportBusiness, user.businessId, now);
  const size = await exportSize(user.businessId);
  await logEvent("data_exported", { id: user.id, businessId: user.businessId, name: user.name, email: user.email });
  if (size.documents <= inlineDocuments && size.records <= inlineRecords) {
    const { bytes, filename } = await buildExport(user.businessId, now);
    return { kind: "file", bytes, filename };
  }
  const job = await ExportJobModel.create({
    businessId: user.businessId,
    userId: user.id,
    email: user.email,
    name: user.name,
  });
  const id = String(job._id);
  return { kind: "queued", id, email: user.email, build: () => runExportJob(id).then(() => undefined) };
}

/**
 * Builds a queued export, keeps it, and emails the link. Claimed first, so two runs at once build
 * it once; a failure is kept on the job (the daily pass tries again).
 */
export async function runExportJob(id: string, origin = appOrigin(), now = new Date()) {
  await connectDb();
  const stuck = new Date(now.getTime() - STUCK_MINUTES * 60_000);
  const job = await ExportJobModel.findOneAndUpdate(
    { _id: id, $or: [{ status: { $in: ["queued", "failed"] } }, { status: "running", startedAt: { $lt: stuck } }] },
    { status: "running", startedAt: now },
    { returnDocument: "after" },
  ).setOptions(ALL_BUSINESSES);
  if (!job) return null;
  const businessId = String(job.businessId);
  try {
    const { bytes } = await buildExport(businessId, now);
    const key = storeKey(businessId, id);
    await keep(key, businessId, bytes);
    const expiresAt = new Date(now.getTime() + EXPORT_DAYS * 86_400_000);
    await ExportJobModel.updateOne(
      { _id: id, businessId },
      { status: "done", storeKey: key, bytes: bytes.length, doneAt: new Date(), expiresAt, error: "" },
    );
    await sendFowlexTemplate(
      job.email,
      exportReady({ name: job.name, link: `${origin}/api/settings/export/${id}`, days: EXPORT_DAYS }),
      { origin },
    );
    return "done";
  } catch (error) {
    console.error("[export] building", id, error);
    await ExportJobModel.updateOne(
      { _id: id, businessId },
      { status: "failed", error: String((error as Error).message ?? error).slice(0, 300) },
    );
    return "failed";
  }
}

/** The daily pass: exports still waiting (their background run never came, failed or stopped). */
export async function runWaitingExports(origin = appOrigin(), now = new Date()) {
  await connectDb();
  const stuck = new Date(now.getTime() - STUCK_MINUTES * 60_000);
  const waiting = await ExportJobModel.find(
    {
      $or: [
        { status: { $in: ["queued", "failed"] }, createdAt: { $lt: new Date(now.getTime() - 5 * 60_000) } },
        { status: "running", startedAt: { $lt: stuck } },
      ],
      createdAt: { $gt: new Date(now.getTime() - EXPORT_DAYS * 86_400_000) },
    },
    { _id: 1 },
  )
    .setOptions(ALL_BUSINESSES)
    .sort({ createdAt: 1 })
    .limit(3)
    .lean();
  let built = 0;
  for (const job of waiting) if ((await runExportJob(String(job._id), origin, now)) === "done") built++;
  return built;
}

/**
 * A finished export, for the owner who asked, signed in, until its link runs out. Anyone else, or
 * after that: a 404 or a 410.
 */
export async function readExport(user: CurrentUser, id: string, now = new Date()) {
  if (!Types.ObjectId.isValid(id)) throw new HttpError(404, "not_found", "That export isn't here.");
  await connectDb();
  const job = await ExportJobModel.findOne({ _id: id, businessId: user.businessId, userId: user.id }).lean();
  if (!job) throw new HttpError(404, "not_found", "That export isn't here.");
  if (job.status !== "done" || !job.storeKey)
    throw new HttpError(409, "not_ready", "Your export is still being made. We'll email you when it's ready.");
  if (!job.expiresAt || job.expiresAt <= now)
    throw new HttpError(410, "expired", "This link has run out. Export everything again from Settings.");
  const kept = localUploads().get(job.storeKey);
  const body = kept
    ? kept.bytes
    : process.env.BLOB_READ_WRITE_TOKEN
      ? await get(job.storeKey, { access: "private" }).then((b) => (b?.statusCode === 200 ? b.stream : null))
      : null;
  if (!body) throw new HttpError(410, "expired", "This link has run out. Export everything again from Settings.");
  return { body, filename: `Fowlex export ${lagosToday(job.doneAt ?? now)}.zip` };
}
