import { NextResponse } from "next/server";

import { adminAction } from "@/lib/admin/audit";
import { adminRoute, requireAdminPermission } from "@/lib/admin/guard";
import { HttpError } from "@/lib/auth/guard";
import { isJob, runJob } from "@/lib/operations/jobs";

/**
 * Runs a scheduled job now (operations.run), recorded as a run from the console and in the admin
 * audit log. Every job is safe to run again: nothing is charged or sent twice.
 */
export const POST = adminRoute(
  async (request: Request, { params }: RouteContext<"/api/admin/operations/jobs/[job]">) => {
    const admin = await requireAdminPermission("operations.run");
    const { job } = await params;
    if (!isJob(job)) throw new HttpError(404, "not_found", "There's no such job.");
    let result: unknown = null;
    let error = "";
    try {
      result = await runJob(job, { origin: new URL(request.url).origin, trigger: "console", byName: admin.name });
    } catch (e) {
      error = (e as Error).message;
    }
    await adminAction(
      { action: "operations.run", kind: "run_job", target: { type: "job", id: job }, after: { ok: !error, error } },
      async () => undefined,
    );
    if (error) throw new HttpError(502, "job_failed", `It failed: ${error}`);
    return NextResponse.json({ result });
  },
);
