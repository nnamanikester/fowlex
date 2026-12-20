import type { SupportPriority } from "./support-topics";

/**
 * How soon Fowlex answers a message (client-safe: the inbox's timers count down with it). The clock
 * starts when it becomes Fowlex's turn (`awaitingSince`: the person's message, first or again) and
 * runs in plain hours, day and night: a farm's problem doesn't wait for office hours. The targets
 * per priority are set on the console's Settings page (`PlatformSettings.supportSla`).
 */
export type SlaTargets = Record<SupportPriority, number>;

/** Hours to answer, by priority, until the console sets others. */
export const SLA_DEFAULTS: SlaTargets = { urgent: 1, high: 4, normal: 8, low: 24 };

/** Within this share of the target left, it's "due soon". */
const SOON = 0.25;

export type Sla = {
  /** When the answer is due. */
  dueAt: string;
  /** Minutes left; negative when it's late. */
  minutesLeft: number;
  state: "ok" | "soon" | "breached";
};

/** The reply timer for a message, or null when it isn't Fowlex's turn (answered, or resolved). */
export function slaOf(
  t: { priority: SupportPriority; awaitingSince: string | Date | null; status: string },
  targets: SlaTargets,
  now: Date = new Date(),
): Sla | null {
  if (!t.awaitingSince || t.status !== "open") return null;
  const hours = targets[t.priority] ?? SLA_DEFAULTS[t.priority];
  const due = new Date(new Date(t.awaitingSince).getTime() + hours * 3_600_000);
  const minutesLeft = Math.round((due.getTime() - now.getTime()) / 60_000);
  return {
    dueAt: due.toISOString(),
    minutesLeft,
    state: minutesLeft < 0 ? "breached" : minutesLeft <= hours * 60 * SOON ? "soon" : "ok",
  };
}

/** "Due in 2h 15m", "Late by 40m": the timer in words. */
export function slaWords(sla: Sla) {
  const m = Math.abs(sla.minutesLeft);
  const span =
    m >= 1440
      ? `${Math.floor(m / 1440)}d ${Math.floor((m % 1440) / 60)}h`
      : m >= 60
        ? `${Math.floor(m / 60)}h ${m % 60}m`
        : `${m}m`;
  return sla.minutesLeft < 0 ? `Late by ${span}` : `Due in ${span}`;
}
