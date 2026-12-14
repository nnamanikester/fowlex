import { runAs, MIGRATION } from "@/lib/audit/context";
import { MigrationRunModel } from "@/models/migration-run";

export type MigrationContext = {
  /** Count what would change, change nothing. */
  dryRun: boolean;
  log: (line: string) => void;
};

/**
 * A change to existing data that ships with the code needing it. `up` must be safe to run again
 * (a re-run after a failure finishes the job and changes nothing already done), and returns what
 * it changed, or in a dry run what it would.
 */
export type Migration = {
  /** Sortable and never reused: `2026-12-14-businesses`. */
  id: string;
  description: string;
  up: (ctx: MigrationContext) => Promise<Record<string, unknown>>;
};

export type MigrationOutcome = { id: string; status: "ran" | "already done" | "would run"; result?: unknown };

/** A run that has said nothing for this long is taken to have died, and may be claimed again. */
export const STALE_AFTER_MS = 30 * 60_000;
const WAIT_STEP_MS = 2_000;

/**
 * Runs, in order, every migration this database hasn't had. Each is claimed first, so a second
 * deploy at the same moment waits for it rather than running it twice; one that failed or died is
 * run again. Stops at the first failure: later migrations may rely on it.
 */
export async function runMigrations(
  migrations: Migration[],
  { dryRun = false, log = () => {}, waitMs = STALE_AFTER_MS }: Partial<MigrationContext> & { waitMs?: number } = {},
): Promise<MigrationOutcome[]> {
  const ids = migrations.map((m) => m.id);
  if (new Set(ids).size !== ids.length) throw new Error("Two migrations share an id.");
  const outcomes: MigrationOutcome[] = [];
  for (const migration of [...migrations].sort((a, b) => a.id.localeCompare(b.id))) {
    const done = await MigrationRunModel.exists({ _id: migration.id, status: "done" });
    if (done) {
      outcomes.push({ id: migration.id, status: "already done" });
      continue;
    }
    if (dryRun) {
      log(`Would run ${migration.id}: ${migration.description}`);
      outcomes.push({ id: migration.id, status: "would run", result: await migration.up({ dryRun, log }) });
      continue;
    }
    if (!(await claim(migration, waitMs, log))) {
      outcomes.push({ id: migration.id, status: "already done" });
      continue;
    }
    log(`Running ${migration.id}: ${migration.description}`);
    try {
      const result = await runAs(MIGRATION, () => migration.up({ dryRun, log }));
      await MigrationRunModel.updateOne({ _id: migration.id }, { status: "done", finishedAt: new Date(), result });
      outcomes.push({ id: migration.id, status: "ran", result });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      await MigrationRunModel.updateOne(
        { _id: migration.id },
        { status: "failed", finishedAt: new Date(), error: message },
      );
      throw new Error(`Migration ${migration.id} failed: ${message}`, { cause: error });
    }
  }
  return outcomes;
}

/**
 * Takes the migration for this run. False when another run finished it meanwhile. Waits while
 * another run has it; takes it over when that run failed or went quiet.
 */
async function claim(migration: Migration, waitMs: number, log: (line: string) => void) {
  const deadline = Date.now() + waitMs;
  for (;;) {
    const now = new Date();
    const fresh = {
      description: migration.description,
      status: "running" as const,
      startedAt: now,
      finishedAt: null,
      error: "",
    };
    try {
      await MigrationRunModel.create({ _id: migration.id, ...fresh });
      return true;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
    const retaken = await MigrationRunModel.findOneAndUpdate(
      {
        _id: migration.id,
        $or: [
          { status: "failed" },
          { status: "running", startedAt: { $lt: new Date(now.getTime() - STALE_AFTER_MS) } },
        ],
      },
      fresh,
    );
    if (retaken) return true;
    if (await MigrationRunModel.exists({ _id: migration.id, status: "done" })) return false;
    if (Date.now() >= deadline) throw new Error(`Migration ${migration.id} is still running elsewhere.`);
    log(`Waiting for ${migration.id}, running elsewhere…`);
    await new Promise((resolve) => setTimeout(resolve, WAIT_STEP_MS));
  }
}
