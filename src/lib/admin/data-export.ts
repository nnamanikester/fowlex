import "server-only";

import { strToU8, zipSync } from "fflate";

import { type CsvValue, toCsv } from "@/lib/csv";

/**
 * A business's export as owners can open it (plan step 7.9): a .zip of one spreadsheet (CSV) per
 * kind of record, with plain column headings, naira as naira and dates in Lagos time; the business
 * itself; a note on what's inside; and everything again as one JSON file, for completeness.
 */

type Doc = Record<string, unknown>;
export type ExportFile = { exportedAt: string; business: unknown; collections: Record<string, unknown[]> };

/** Friendlier file names for the collections whose names run words together. */
const NAMES: Record<string, string> = {
  balanceentries: "balance-entries",
  billinginvoices: "fowlex-invoices",
  billingpayments: "payments-to-fowlex",
  checkedrecords: "checked-records",
  contractchanges: "contract-changes",
  contracttemplates: "contract-templates",
  dailylogs: "daily-logs",
  farmdays: "farm-days",
  eggsettings: "egg-settings",
  expensecategories: "expense-categories",
  forecastsnapshots: "forecast-snapshots",
  healthevents: "health-events",
  inventoryitems: "inventory-items",
  payrollruns: "payroll-runs",
  paystackaccounts: "paystack-accounts",
  recurringexpenses: "recurring-expenses",
  salesorders: "sales-orders",
  stockcounts: "stock-counts",
  stockmovements: "stock-movements",
  supportrequests: "support-requests",
  users: "people",
  wallettransactions: "wallet-transactions",
};
export const fileNameOf = (collection: string) => `${NAMES[collection] ?? collection}.csv`;

const MONEY = /(Kobo|Minor)$/;
const CHARGES = ["charges.paystackFee", "charges.fowlexCharge", "charges.total"];
/** Money kept in minor units under names that don't say so: the ledger's, and what transfers were charged. */
const MONEY_FIELDS: Record<string, string[]> = {
  wallets: ["balance", "held"],
  wallettransactions: ["amount", "charge", "balanceBefore", "balanceAfter"],
  payouts: CHARGES,
  withdrawals: CHARGES,
};
const isMoney = (key: string, money: string[]) => money.includes(key) || MONEY.test(key.split(".").at(-1)!);
const ISO_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** "amountKobo" → "Amount (₦)", "_id" → "ID", "customer.farmId" → "Customer farm ID". */
export function heading(key: string, money = MONEY.test(key.split(".").at(-1)!)) {
  const words = key
    .split(".")
    .map((part) =>
      part === "_id"
        ? "ID"
        : part
            .replace(MONEY, "")
            .replace(/Id$/, " ID")
            .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
            .replace(/_/g, " ")
            .toLowerCase()
            .replace(/\bid\b/g, "ID"),
    )
    .join(" ")
    .trim();
  const text = words.charAt(0).toUpperCase() + words.slice(1);
  return money ? `${text} (₦)` : text;
}

const LAGOS = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Lagos",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});
/** "2026-12-16T08:00:00.000Z" → "2026-12-16 09:00", Lagos time. */
export const lagosTime = (iso: string) => LAGOS.format(new Date(iso)).replace(", ", " ");

/** A record's fields, nested ones as "a.b"; a list of plain values joined, a list of records as JSON. */
function flatten(doc: Doc, prefix = "", out: Doc = {}) {
  for (const [k, v] of Object.entries(doc)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (k === "__v") continue;
    if (Array.isArray(v))
      out[key] = v.every((x) => x === null || typeof x !== "object") ? v.join("; ") : JSON.stringify(v);
    else if (v && typeof v === "object") flatten(v as Doc, key, out);
    else out[key] = v;
  }
  return out;
}

function cell(value: unknown, money: boolean): CsvValue {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return money ? value / 100 : value;
  if (typeof value === "boolean") return value ? "Yes" : "No";
  const s = String(value);
  return ISO_TIME.test(s) ? lagosTime(s) : s;
}

/**
 * How a stock movement came about, in words, first in its row (Phase 14.4): an accountant tells feed
 * logged by hand from feed shared from a count.
 */
export function movementHow(m: Doc) {
  const source = (m.source as Doc | null | undefined)?.kind;
  if (source === "count") return m.batchId ? "Shared from a count" : "Store count";
  if (source === "daily-log") return m.type === "laid" ? "Laid (daily log)" : "Logged (daily log)";
  if (source === "farm-day") return m.batchId ? "Finished, shared (farm's day)" : "Finished (farm's day)";
  if (source === "health") return "Health record";
  if (source === "purchase") return "Bought";
  if (source === "sales-order") return "Sold";
  if (source === "egg-setting") return "Set in the hatchery";
  if (m.type === "adjustment") return "Counted on its page";
  if (m.type === "usage") return "Used, by hand";
  return "By hand";
}
/** Columns worked out for a kind of record, put first. */
const DERIVED: Record<string, (d: Doc) => Doc> = { stockmovements: (d) => ({ how: movementHow(d), ...d }) };

/** One spreadsheet of records: a column for every field any of them has, in the order first met. */
export function csvOf(docs: unknown[], collection = "") {
  const money = MONEY_FIELDS[collection] ?? [];
  const derive = DERIVED[collection] ?? ((d: Doc) => d);
  const rows = docs.map((d) => flatten(derive(d as Doc)));
  const keys: string[] = [];
  for (const r of rows) for (const k of Object.keys(r)) if (!keys.includes(k)) keys.push(k);
  return toCsv(
    keys.map((k) => heading(k, isMoney(k, money))),
    rows.map((r) => keys.map((k) => cell(r[k], isMoney(k, money)))),
  );
}

const README = (file: ExportFile, name: string, documents: string[] = []) =>
  [
    `Everything ${name} keeps on Fowlex, exported ${lagosTime(file.exportedAt)} (Lagos time).`,
    "",
    "Each .csv file is one kind of record and opens in Excel, Google Sheets or Numbers.",
    "Amounts marked (₦) are in naira. Dates and times are Lagos time.",
    "business.csv is the business itself. everything.json holds all of it again, for completeness.",
    "",
    "Files:",
    ...Object.entries(file.collections).map(
      ([c, docs]) => `  ${fileNameOf(c)}: ${docs.length} record${docs.length === 1 ? "" : "s"}`,
    ),
    ...(documents.length
      ? [
          "",
          "Documents (PDFs of invoices, statements, payslips and Fowlex's invoices, and the receipts attached to expenses):",
          ...documents.map((d) => `  ${d}`),
        ]
      : []),
    "",
  ].join("\r\n");

/** The .zip a business is sent, with any `documents` (PDFs, receipts) by their path in it. */
export function exportZip(file: ExportFile, name: string, documents: Record<string, Uint8Array> = {}) {
  const files: Record<string, Uint8Array> = {
    "README.txt": strToU8(README(file, name, Object.keys(documents))),
    "business.csv": strToU8(csvOf([file.business])),
  };
  for (const [collection, docs] of Object.entries(file.collections))
    files[fileNameOf(collection)] = strToU8(csvOf(docs, collection));
  files["everything.json"] = strToU8(JSON.stringify(file, null, 2));
  for (const [path, bytes] of Object.entries(documents)) files[path] = bytes;
  return zipSync(files, { level: 6, mtime: new Date(file.exportedAt) });
}
