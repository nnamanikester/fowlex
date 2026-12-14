import "server-only";

import { type Doc, naira, newDoc, pdfDay as day, type Tone } from "@/lib/pdf";
import { Types } from "mongoose";

import { HttpError } from "@/lib/auth/guard";
import { paletteFor } from "@/lib/brand/palette";
import { entitlementsOf } from "@/lib/plans/entitlements";
import { connectDb } from "@/lib/db";
import { sendTemplate } from "@/lib/emails/send";
import { payslip as payslipEmail } from "@/lib/emails/templates";
import { formatNaira } from "@/lib/money";
import { monthName } from "@/lib/people/advance-rules";
import { PAY_TYPE_LABELS, type PayType } from "@/lib/people/rules";
import { withOwnName } from "@/lib/settings/service";
import { maskAccount } from "@/lib/suppliers/rules";
import { BusinessModel } from "@/models/business";
import { EmployeeModel } from "@/models/employee";
import { ExpenseModel } from "@/models/expense";
import { PayrollRunModel } from "@/models/payroll-run";
import { SettingsModel } from "@/models/settings";

export type Payslip = {
  lineId: string;
  runId: string;
  number: string;
  period: string;
  farm: string;
  name: string;
  job: string;
  payType: PayType;
  basis: string;
  grossKobo: number;
  bonusKobo: number;
  advanceKobo: number;
  deductionKobo: number;
  deductionNote: string;
  netKobo: number;
  bank: string;
  email: string;
  paidOn: string | null;
  paymentStatus: string;
  method: string;
  emailedAt: string | null;
};

const METHODS: Record<string, string> = {
  paystack: "Paystack transfer",
  transfer: "bank transfer",
  cash: "cash",
  pos: "POS",
};

type Line = {
  _id: Types.ObjectId;
  employeeId: Types.ObjectId;
  name: string;
  job?: string;
  payType: PayType;
  basis?: string;
  grossKobo: number;
  bonusKobo: number;
  advanceKobo: number;
  deductionKobo: number;
  deductionNote?: string;
  netKobo: number;
  excluded: boolean;
  emailedAt?: Date | null;
};
type Run = {
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  number: string;
  period: string;
  status: string;
  lines: Line[];
};

/** The payslips of approved runs: all of a run's, or one person's across runs. */
async function payslips(
  businessId: string,
  filter: { runId?: string; employeeId?: string; lineId?: string },
): Promise<Payslip[]> {
  await connectDb();
  const runs = (await PayrollRunModel.find({
    businessId,
    status: "approved",
    ...(filter.runId && { _id: filter.runId }),
    ...(filter.employeeId && { "lines.employeeId": filter.employeeId }),
    ...(filter.lineId && { "lines._id": filter.lineId }),
  })
    .sort({ period: -1 })
    .lean()) as unknown as Run[];
  const lines = runs.flatMap((run) =>
    run.lines
      .map((line, i) => ({ run, line, n: i + 1 }))
      .filter(
        ({ line }) =>
          !line.excluded &&
          (line.netKobo > 0 || line.advanceKobo > 0) &&
          (!filter.employeeId || String(line.employeeId) === filter.employeeId) &&
          (!filter.lineId || String(line._id) === filter.lineId),
      ),
  );
  const [farm, people, expenses] = await Promise.all([
    BusinessModel.findOne({ _id: businessId }, { name: 1 }).lean(),
    EmployeeModel.find({ _id: { $in: lines.map((l) => l.line.employeeId) } }, { email: 1, bank: 1 })
      .setOptions({ withDeleted: true })
      .lean(),
    ExpenseModel.find(
      { "source.kind": "payslip", "source.id": { $in: lines.map((l) => l.line._id) } },
      { paymentStatus: 1, paidOn: 1, method: 1, source: 1 },
    ).lean(),
  ]);
  const person = new Map(people.map((p) => [String(p._id), p]));
  const paid = new Map(expenses.map((e) => [String(e.source!.id), e]));
  return lines.map(({ run, line, n }) => {
    const p = person.get(String(line.employeeId));
    const e = paid.get(String(line._id));
    return {
      lineId: String(line._id),
      runId: String(run._id),
      number: `${run.number}-${String(n).padStart(2, "0")}`,
      period: run.period,
      farm: farm?.name ?? "",
      name: line.name,
      job: line.job ?? "",
      payType: line.payType,
      basis: line.basis ?? "",
      grossKobo: line.grossKobo,
      bonusKobo: line.bonusKobo,
      advanceKobo: line.advanceKobo,
      deductionKobo: line.deductionKobo,
      deductionNote: line.deductionNote ?? "",
      netKobo: line.netKobo,
      bank: p?.bank ? `${p.bank.bankName} ${maskAccount(p.bank.accountNumber)}` : "",
      email: p?.email ?? "",
      paidOn: e?.paymentStatus === "paid" ? (e.paidOn ?? null) : null,
      paymentStatus: e?.paymentStatus ?? (line.netKobo > 0 ? "unpaid" : "paid"),
      method: e?.method ?? "",
      emailedAt: line.emailedAt ? line.emailedAt.toISOString() : null,
    };
  });
}

/** Someone's payslips, newest month first. */
export const listPayslips = (businessId: string, employeeId: string) =>
  Types.ObjectId.isValid(employeeId) ? payslips(businessId, { employeeId }) : Promise.resolve([]);

/** An approved run's payslips (or one of them) as a PDF, one page each. */
export async function payslipPdf(businessId: string, runId: string, lineId?: string) {
  if (!Types.ObjectId.isValid(runId) || (lineId && !Types.ObjectId.isValid(lineId)))
    throw new HttpError(404, "not_found", "That payslip doesn't exist.");
  const slips = await payslips(businessId, { runId, lineId });
  if (!slips.length) throw new HttpError(404, "not_found", "There are no payslips here yet: approve the pay first.");
  const one = lineId ? slips[0] : null;
  return {
    bytes: await render(businessId, slips),
    filename: one
      ? `Payslip ${one.period} ${one.name.normalize("NFD")}.pdf`.replace(/[^\w .-]/g, "")
      : `Payslips ${slips[0].period}.pdf`,
  };
}

/**
 * Emails someone their payslip once their pay is paid (Paystack or cash). Quietly skipped for
 * anyone with no email, and for expenses that aren't payslips.
 */
export async function emailPayslip(expenseId: string, { force = false }: { force?: boolean } = {}) {
  await connectDb();
  const expense = await ExpenseModel.findById(expenseId, { businessId: 1, source: 1, paymentStatus: 1 }).lean();
  if (!expense || expense.source?.kind !== "payslip" || !expense.source.id) return false;
  if (!force && expense.paymentStatus !== "paid") return false;
  const [slip] = await payslips(String(expense.businessId), { lineId: String(expense.source.id) });
  if (!slip?.email || (!force && slip.emailedAt)) return false;
  const pdf = await render(String(expense.businessId), [slip]);
  const month = monthName(slip.period);
  await sendTemplate(
    String(expense.businessId),
    slip.email,
    payslipEmail({
      name: slip.name,
      farm: slip.farm,
      month,
      netKobo: slip.netKobo,
      net: formatNaira(slip.netKobo),
      paidOn: slip.paidOn || null,
    }),
    { attachments: [{ filename: `Payslip ${slip.period}.pdf`, content: Buffer.from(pdf).toString("base64") }] },
  );
  await PayrollRunModel.updateOne({ "lines._id": slip.lineId }, { $set: { "lines.$.emailedAt": new Date() } });
  return true;
}

/** Emails a payslip again, whether or not it's paid yet. */
export async function resendPayslip(businessId: string, runId: string, lineId: string) {
  const [slip] =
    Types.ObjectId.isValid(lineId) && Types.ObjectId.isValid(runId)
      ? await payslips(businessId, { runId, lineId })
      : [];
  if (!slip) throw new HttpError(404, "not_found", "That payslip doesn't exist.");
  if (!slip.email) throw new HttpError(409, "no_email", `Add ${slip.name}'s email on People to send them payslips.`);
  const expense = await ExpenseModel.findOne({ "source.kind": "payslip", "source.id": lineId }, { _id: 1 }).lean();
  if (!expense) throw new HttpError(409, "no_pay", `${slip.name} has nothing to be paid this month.`);
  await emailPayslip(String(expense._id), { force: true });
  return { to: slip.email };
}

async function render(businessId: string, slips: Payslip[]) {
  const first = slips[0];
  const found = await SettingsModel.findOne(
    { businessId },
    { businessName: 1, address: 1, phone: 1, email: 1, brand: 1 },
  ).lean();
  const settings = await withOwnName(businessId, { address: "", phone: "", email: "", ...found });
  const name = settings.businessName || first.farm || "Farm";
  const doc = await newDoc({
    title: slips.length === 1 ? `Payslip ${first.number}` : `Payslips ${first.period}`,
    kind: "Payslip",
    reference: `${monthName(first.period)} · ${first.number}`,
    status: statusOf(first),
    brand: {
      name,
      address: settings?.address,
      phone: settings?.phone,
      email: settings?.email,
      colours: paletteFor(settings, await entitlementsOf(String(businessId))),
    },
  });
  slips.forEach((slip, i) => {
    if (i) doc.section({ reference: `${monthName(slip.period)} · ${slip.number}`, status: statusOf(slip) });
    drawPayslip(doc, slip);
  });
  return doc.save(
    slips.length === 1 ? `${name} · Payslip ${first.number}` : `${name} · Payslips for ${monthName(first.period)}`,
  );
}

const statusOf = (s: Payslip): { label: string; tone: Tone } =>
  s.paidOn ? { label: "Paid", tone: "success" } : { label: "Not paid yet", tone: "warning" };

function drawPayslip(doc: Doc, s: Payslip) {
  doc.facts([
    { label: "Pay period", value: monthName(s.period) },
    { label: "Paid on", value: s.paidOn ? day(s.paidOn) : "Not yet" },
    { label: "Paid by", value: s.paidOn ? (METHODS[s.method] ?? s.method) : "—" },
    { label: "Net pay", value: naira(s.netKobo), strong: true },
  ]);
  doc.parties([
    { label: "Employee", lines: [s.name, s.job || PAY_TYPE_LABELS[s.payType]] },
    { label: "Paid", lines: [PAY_TYPE_LABELS[s.payType], s.bank || "In cash"] },
  ]);
  const earnings: [string, number][] = [
    [`Pay: ${s.basis}`, s.grossKobo],
    ...(s.bonusKobo ? ([["Bonus", s.bonusKobo]] as [string, number][]) : []),
  ];
  doc.table({
    columns: [{ header: "Earnings" }, { header: "Amount", width: 130, align: "right" }],
    rows: earnings.map(([l, k]) => [l, naira(k)]),
    foot: [["Total earnings", naira(earnings.reduce((n, [, k]) => n + k, 0))]],
  });
  const deductions: [string, number][] = [
    ...(s.advanceKobo ? ([["Salary advance taken back", s.advanceKobo]] as [string, number][]) : []),
    ...(s.deductionKobo ? ([[s.deductionNote || "Deduction", s.deductionKobo]] as [string, number][]) : []),
  ];
  if (deductions.length)
    doc.table({
      columns: [{ header: "Deductions" }, { header: "Amount", width: 130, align: "right" }],
      rows: deductions.map(([l, k]) => [l, naira(-k)]),
      foot: [["Total deductions", naira(-deductions.reduce((n, [, k]) => n + k, 0))]],
    });
  doc.due("Net pay", naira(s.netKobo), {
    full: true,
    note: s.paidOn
      ? `Paid on ${day(s.paidOn)} by ${METHODS[s.method] ?? s.method}`
      : s.netKobo
        ? "Not paid yet"
        : "Nothing to pay this month",
  });
}
