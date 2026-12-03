import "server-only";

import { Types } from "mongoose";

import { hensPerCock, MATING } from "./rules";
import type { BatchView } from "./service";
import { connectDb } from "@/lib/db";
import { needsAttention, vaccinationPlan, withdrawalUntil } from "@/lib/health/rules";
import { HealthEventModel } from "@/models/health-event";

/**
 * Something about a batch that needs doing or knowing, shown wherever batches are looked at (the
 * overview, the batches page) and not only on the batch's own page:
 * - a vaccine due today or overdue (record it on its health tab);
 * - a drug withdrawal: no birds sold for meat until after a day;
 * - a breeder flock with too few cocks for its eggs to be fertile.
 */
export type BatchAlert = {
  batchId: string;
  code: string;
  kind: "vaccine-overdue" | "vaccine-due" | "withdrawal" | "cocks";
  /** What it's about: the vaccine, the last day of withdrawal, the hens to a cock. */
  subject: string;
  /** For a dose: the day it was due, or its day of age. For a withdrawal: the day it ends. */
  date: string | null;
  day: number | null;
  /** Where to act on it. */
  href: string;
};

/** Most urgent first: overdue doses, doses due, then what to know. */
const RANK: Record<BatchAlert["kind"], number> = { "vaccine-overdue": 0, "vaccine-due": 1, cocks: 2, withdrawal: 3 };

/** The warnings for the farm's open batches (growing or selling), most urgent first. */
export async function batchAlerts(
  farmId: string,
  batches: Pick<
    BatchView,
    | "id"
    | "code"
    | "phase"
    | "status"
    | "breed"
    | "placedOn"
    | "ageAtPlacementDays"
    | "breeder"
    | "liveBirds"
    | "liveCocks"
  >[],
  today: string,
): Promise<BatchAlert[]> {
  const open = batches.filter((b) => b.phase === "active" || b.phase === "selling");
  if (!open.length) return [];
  await connectDb();
  const events = await HealthEventModel.find(
    { farmId, batchId: { $in: open.map((b) => new Types.ObjectId(b.id)) } },
    { batchId: 1, date: 1, scheduleKey: 1, withdrawalDays: 1 },
  ).lean();
  const alerts: BatchAlert[] = [];
  for (const b of open) {
    const mine = events.filter((e) => String(e.batchId) === b.id);
    const given = new Map(mine.filter((e) => e.scheduleKey).map((e) => [e.scheduleKey!, e.date]));
    const health = `/batches/${b.id}?tab=health`;
    for (const dose of needsAttention(vaccinationPlan(b, given, today)))
      alerts.push({
        batchId: b.id,
        code: b.code,
        kind: dose.state === "overdue" ? "vaccine-overdue" : "vaccine-due",
        subject: dose.vaccine,
        date: dose.dueOn,
        day: dose.day,
        href: health,
      });
    const until = withdrawalUntil(
      mine.map((e) => ({ date: e.date, withdrawalDays: e.withdrawalDays ?? 0 })),
      today,
    );
    if (until)
      alerts.push({
        batchId: b.id,
        code: b.code,
        kind: "withdrawal",
        subject: until,
        date: until,
        day: null,
        href: health,
      });
    if (b.breeder) {
      const ratio = hensPerCock(b.liveBirds, b.liveCocks);
      if (ratio === null || ratio > MATING.most)
        alerts.push({
          batchId: b.id,
          code: b.code,
          kind: "cocks",
          subject: ratio === null ? "no cocks" : `1 to ${ratio.toLocaleString("en-NG")}`,
          date: null,
          day: null,
          href: `/batches/${b.id}`,
        });
    }
  }
  return alerts.sort((a, b) => RANK[a.kind] - RANK[b.kind] || a.code.localeCompare(b.code));
}
