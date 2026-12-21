// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmailPanel, JobsPanel, MaintenancePanel, RolloutPanel, WebhooksPanel } from "./operations-panels";
import { MaintenanceBanner } from "@/components/kit/maintenance-banner";
import type { RolloutRow } from "@/lib/operations/service";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/operations",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.replace.mockReset();
});
const paged = <T,>(rows: T[], over: Record<string, number> = {}) => ({
  rows,
  total: rows.length,
  page: 1,
  size: 25,
  ...over,
});

type Call = { path: string; method: string; body: unknown };
/** A fake console API: answers by "METHOD path" (or path for GETs), recording every call. */
function api(answers: Record<string, unknown | ((call: Call) => unknown)>) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const method = init.method ?? "GET";
      const call = { path, method, body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const key = [`${method} ${path}`, path, `${method} *`].find((k) => k in answers);
      const answer = key ? answers[key] : {};
      const value = typeof answer === "function" ? answer(call) : answer;
      if (value instanceof Response) return value;
      return new Response(JSON.stringify(value));
    }),
  );
  return calls;
}
const refused = (message: string, field?: string, status = 400) =>
  new Response(JSON.stringify({ error: { code: "x", message, field } }), { status });

const AT = "2026-12-16T05:30:00.000Z";
const STATE = {
  jobs: [
    {
      key: "billing",
      label: "Billing: trials, renewals, retries, reminders",
      schedule: "Daily, 06:30 Lagos",
      last: {
        at: AT,
        ok: true,
        seconds: 2.4,
        trigger: "schedule",
        byName: "",
        error: "",
        result: {},
        continues: true,
        businesses: 480,
      },
      lastFailure: { at: "2026-12-14T05:30:00.000Z", error: "Paystack timed out" },
      failures: 3,
    },
    {
      key: "hatchery",
      label: "Hatchery reminders",
      schedule: "Daily, 16:00 Lagos",
      last: { at: AT, ok: false, seconds: 0.3, trigger: "console", byName: "Sade", error: "Mail down", result: null },
      lastFailure: { at: AT, error: "Mail down" },
      failures: 1,
    },
    {
      key: "reconcile",
      label: "Reconcile",
      schedule: "Daily",
      last: { at: AT, ok: null, seconds: null, trigger: "schedule", byName: "", error: "", result: null },
      lastFailure: null,
      failures: 0,
    },
    { key: "monthly", label: "Monthly summaries", schedule: "Monthly", last: null, lastFailure: null, failures: 0 },
  ],
  webhooks: paged([
    { id: "w1", event: "charge.success", reference: "pay_1", at: AT, state: "failed", error: "Paystack timed out" },
    { id: "w2", event: "transfer.success", reference: null, at: AT, state: "handled", error: "" },
    { id: "w3", event: "", reference: "x", at: AT, state: "waiting", error: "" },
  ]),
  email: {
    emails: paged([
      { id: "e1", to: "a@f.com", subject: "Your invoice", status: "bounced", error: "", at: AT },
      { id: "e2", to: "b@f.com", subject: "", status: "failed", error: "invalid address", at: AT },
      { id: "e3", to: "c@f.com", subject: "Hi", status: "weird", error: "", at: AT },
    ]),
    lastMonth: { sent: 40, bounced: 1, complained: 0, failed: 1 },
  },
  maintenance: null,
};

describe("scheduled jobs", () => {
  it("shows how each last ran, and runs one now, saying when it fails", async () => {
    let fail = true;
    const calls = api({
      "/api/operations": STATE,
      "POST /api/operations/jobs/hatchery": () =>
        fail ? refused("It failed: Mail down", undefined, 502) : { result: {} },
    });
    render(<JobsPanel canRun />);
    const jobs = within(await screen.findByRole("region", { name: "Scheduled jobs" }));
    expect(jobs.getByText("Went through")).toBeTruthy();
    expect(jobs.getByText("Failed")).toBeTruthy();
    expect(jobs.getByText("Running")).toBeTruthy();
    expect(jobs.getByText("Not run yet")).toBeTruthy();
    expect(jobs.getByText(/last 16 Dec, 06:30 in 2.4s/)).toBeTruthy();
    expect(jobs.getByText(/by Sade/)).toBeTruthy();
    expect(jobs.getByText(/Last failed 14 Dec, 06:30: Paystack timed out/)).toBeTruthy();
    expect(jobs.getByText("3 failures in its last 30 runs.")).toBeTruthy();
    expect(jobs.getByText(/carries on from where it stopped in a follow-up run/)).toBeTruthy();

    fireEvent.click(jobs.getByRole("button", { name: "Run Hatchery reminders now" }));
    expect(await jobs.findByText("Hatchery reminders: It failed: Mail down")).toBeTruthy();
    fail = false;
    fireEvent.click(jobs.getByRole("button", { name: "Run Hatchery reminders now" }));
    await waitFor(() => expect(jobs.queryByText(/It failed/)).toBeNull());
    expect(calls.filter((c) => c.method === "POST").length).toBe(2);
  });

  it("offers no Run now to staff who only read", async () => {
    api({ "/api/operations": STATE });
    render(<JobsPanel canRun={false} />);
    await screen.findByRole("region", { name: "Scheduled jobs" });
    expect(screen.queryByRole("button", { name: /now/ })).toBeNull();
  });

  it("says why it can't load", async () => {
    api({ "/api/operations": refused("Your role can't do this.", undefined, 403) });
    render(<JobsPanel canRun />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});

describe("Paystack webhooks", () => {
  it("replays the ones that failed or waited, and narrows to them", async () => {
    let fail = true;
    const calls = api({
      "/api/operations": STATE,
      "/api/operations?webhooks=failed": { ...STATE, webhooks: paged([]) },
      "POST *": () => (fail ? refused("It failed again: Paystack timed out", undefined, 502) : { outcome: "handled" }),
    });
    render(<WebhooksPanel canRun />);
    const hooks = within(await screen.findByRole("region", { name: "Paystack webhooks" }));
    expect(hooks.getByText("Handled")).toBeTruthy();
    expect(hooks.getByText("Unnamed event")).toBeTruthy();
    // Replay on the failed and the waiting one, not the handled one.
    expect(hooks.getAllByRole("button", { name: "Replay" })).toHaveLength(2);
    fireEvent.click(hooks.getAllByRole("button", { name: "Replay" })[0]);
    expect(await hooks.findByText("It failed again: Paystack timed out")).toBeTruthy();
    fail = false;
    fireEvent.click(hooks.getAllByRole("button", { name: "Replay" })[0]);
    await waitFor(() => expect(hooks.queryByText(/failed again/)).toBeNull());
    expect(calls.filter((c) => c.method === "POST").map((c) => c.path)).toEqual([
      "/api/operations/webhooks/w1",
      "/api/operations/webhooks/w1",
    ]);

    fireEvent.click(hooks.getByRole("button", { name: /^Show/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Failed or waiting/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/operations?webhooks=failed", { scroll: false });
    cleanup();
    nav.query = "webhooks=failed";
    render(<WebhooksPanel canRun />);
    expect(await screen.findByText("Nothing to replay")).toBeTruthy();
  });

  it("pages the events, keeping the filter and page in the address", async () => {
    nav.query = "webhooks=failed&webhooksPage=2";
    const calls = api({
      "/api/operations?webhooks=failed&webhooksPage=2": {
        ...STATE,
        webhooks: paged(STATE.webhooks.rows, { total: 60, page: 2 }),
      },
    });
    render(<WebhooksPanel canRun />);
    const hooks = within(await screen.findByRole("region", { name: "Paystack webhooks" }));
    expect(await hooks.findByText("26–50")).toBeTruthy();
    expect(calls[0].path).toBe("/api/operations?webhooks=failed&webhooksPage=2");
    fireEvent.click(hooks.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/operations?webhooks=failed&webhooksPage=3", { scroll: false });
    fireEvent.click(hooks.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/operations?webhooks=failed", { scroll: false });
  });

  it("is calm with no events, and offers no replay to readers", async () => {
    api({ "/api/operations": { ...STATE, webhooks: paged([]) } });
    render(<WebhooksPanel canRun={false} />);
    expect(await screen.findByText("No events yet")).toBeTruthy();
  });
});

describe("email", () => {
  it("counts the month's trouble and lists each email with how it went", async () => {
    const calls = api({
      "/api/operations": STATE,
      "/api/operations?email=bounced": { ...STATE, email: { ...STATE.email, emails: paged([]) } },
    });
    render(<EmailPanel />);
    const month = within(await screen.findByRole("region", { name: "Last 30 days" }));
    expect(month.getByText("40")).toBeTruthy();
    expect(month.getByText("Bounced, last 30 days")).toBeTruthy();
    const list = within(screen.getByRole("region", { name: "Emails" }));
    expect(list.getByText("Bounced")).toBeTruthy();
    expect(list.getByText("No subject")).toBeTruthy();
    expect(list.getByText("invalid address")).toBeTruthy();
    expect(list.getByText("weird")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: /^Status/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Bounced" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/operations?email=bounced", { scroll: false });
    cleanup();
    nav.query = "email=bounced";
    render(<EmailPanel />);
    expect(await screen.findByText("None like that")).toBeTruthy();
    expect(calls.map((c) => c.path)).toContain("/api/operations?email=bounced");
  });

  it("pages the emails, keeping the status and page in the address", async () => {
    nav.query = "email=bounced&emailsPage=3";
    const calls = api({
      "/api/operations?email=bounced&emailsPage=3": {
        ...STATE,
        email: { ...STATE.email, emails: paged(STATE.email.emails.rows, { total: 80, page: 3 }) },
      },
    });
    render(<EmailPanel />);
    const list = within(await screen.findByRole("region", { name: "Emails" }));
    expect(await list.findByText("51–75")).toBeTruthy();
    expect(calls[0].path).toBe("/api/operations?email=bounced&emailsPage=3");
    fireEvent.click(list.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/operations?email=bounced&emailsPage=2", { scroll: false });
  });

  it("teaches what shows here when nothing was sent", async () => {
    api({
      "/api/operations": {
        ...STATE,
        email: { emails: paged([]), lastMonth: { sent: 0, bounced: 0, complained: 0, failed: 0 } },
      },
    });
    render(<EmailPanel />);
    expect(await screen.findByText("No emails yet")).toBeTruthy();
  });
});

describe("the maintenance notice", () => {
  it("is put up with a line and an end, refused with why, and taken down", async () => {
    let up: unknown = null;
    const calls = api({
      "/api/operations": () => ({ ...STATE, maintenance: up }),
      "PATCH /api/operations/maintenance": (call: Call) => {
        const body = call.body as Record<string, unknown>;
        if (body.off) {
          up = null;
          return { maintenance: null };
        }
        if (!body.message) return refused("Say what's happening.", "message");
        up = { message: body.message, until: body.until || null, byName: "Sade", at: AT };
        return { maintenance: up };
      },
    });
    render(<MaintenancePanel canRun />);
    const panel = within(await screen.findByRole("region", { name: "Maintenance notice" }));
    fireEvent.click(panel.getByRole("button", { name: "Put it up" }));
    expect(await panel.findByText("Say what's happening.")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("What businesses see"), { target: { value: "Payments are slow." } });
    fireEvent.change(panel.getByLabelText("Until (optional)"), { target: { value: "2026-12-16T18:00" } });
    fireEvent.click(panel.getByRole("button", { name: "Put it up" }));
    expect(await panel.findByText("Payments are slow.")).toBeTruthy();
    expect(panel.getByText(/Up since 16 Dec, 06:30 by Sade, until/)).toBeTruthy();
    expect(
      (calls.find((c) => c.method === "PATCH" && (c.body as { until?: string }).until)!.body as { until: string })
        .until,
    ).toMatch(/^2026-12-16T\d\d:00:00.000Z$/);
    fireEvent.click(panel.getByRole("button", { name: "Take it down" }));
    expect(await panel.findByRole("button", { name: "Put it up" })).toBeTruthy();
  });

  it("says when it's up until taken down, and shows readers no buttons", async () => {
    api({
      "/api/operations": { ...STATE, maintenance: { message: "Upgrading.", until: null, byName: "Sade", at: AT } },
    });
    render(<MaintenancePanel canRun={false} />);
    expect(await screen.findByText(/until taken down/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
    cleanup();
    api({ "/api/operations": STATE });
    render(<MaintenancePanel canRun={false} />);
    expect(await screen.findByText("No notice is up.")).toBeTruthy();
  });

  it("shows the notice across the app, with its end when known", () => {
    render(<MaintenanceBanner message="Payments are slow." until={AT} />);
    expect(screen.getByRole("status", { name: "From Fowlex" }).textContent).toBe(
      "Payments are slow. Until 16 Dec, 06:30.",
    );
    cleanup();
    render(<MaintenanceBanner message="Upgrading." until={null} />);
    expect(screen.getByRole("status").textContent).toBe("Upgrading.");
  });
});

describe("trying a feature with some businesses first", () => {
  it("lists who has it, adds found businesses with a reason, and takes one out", async () => {
    let rows: RolloutRow[] = [
      { businessId: "b1", name: "Harbour Birds", byName: "Sade", reason: "Early trial", endsAt: AT },
    ];
    const calls = api({
      "/api/businesses?q=sun&size=6": {
        businesses: [
          { id: "b2", name: "Sunrise Farms" },
          { id: "b1", name: "Harbour Birds" },
        ],
      },
      "POST /api/operations/rollouts/payroll": (call: Call) => {
        const body = call.body as { businessIds: string[]; reason: string };
        if (body.reason.length < 10) return refused("Say why, in at least 10 characters.", "reason");
        rows = [
          ...rows,
          { businessId: "b2", name: "Sunrise Farms", byName: "Sade", reason: body.reason, endsAt: null },
        ];
        return { businesses: rows };
      },
      "DELETE /api/operations/rollouts/payroll": () => {
        rows = rows.slice(1);
        return { businesses: rows };
      },
      "/api/operations/rollouts/payroll": () => ({ businesses: rows }),
      "/api/operations/rollouts/online_payments": { businesses: [] },
    });
    render(<RolloutPanel canRun />);
    const panel = within(await screen.findByRole("region", { name: "Try a feature with some businesses first" }));
    // The first feature that isn't in every plan.
    expect(await panel.findByText("Online payments isn't on for any business beyond its plan.")).toBeTruthy();
    fireEvent.click(panel.getByRole("button", { name: /^Feature/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Payroll" }));
    expect(await panel.findByText("Harbour Birds")).toBeTruthy();
    expect(panel.getByText(/Early trial · Sade · until 16 Dec/)).toBeTruthy();
    // Taking out needs a reason first.
    expect((panel.getByRole("button", { name: "Take Harbour Birds out" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(panel.getByLabelText("Add businesses"), { target: { value: "sun" } });
    fireEvent.click(await panel.findByRole("button", { name: "+ Sunrise Farms" }));
    expect(panel.getByText(/Adding: Sunrise Farms/)).toBeTruthy();
    expect(document.activeElement).toBe(panel.getByLabelText("Add businesses"));
    expect(panel.queryByRole("button", { name: "+ Sunrise Farms" })).toBeNull();
    fireEvent.change(panel.getByLabelText("Why"), { target: { value: "short" } });
    fireEvent.click(panel.getByRole("button", { name: "Switch it on for 1 business" }));
    expect(await panel.findByText("Say why, in at least 10 characters.")).toBeTruthy();
    fireEvent.change(panel.getByLabelText("Why"), { target: { value: "They asked to try payroll" } });
    fireEvent.click(panel.getByRole("button", { name: "Switch it on for 1 business" }));
    expect(await panel.findByText("Sunrise Farms")).toBeTruthy();
    expect(calls.find((c) => c.method === "POST")!.body).toEqual({ businessIds: ["b2"], reason: "short" });

    fireEvent.change(panel.getByLabelText("Why"), { target: { value: "The trial is over now" } });
    fireEvent.click(panel.getByRole("button", { name: "Take Harbour Birds out" }));
    await waitFor(() => expect(panel.queryByText("Harbour Birds")).toBeNull());
    expect(calls.find((c) => c.method === "DELETE")!.body).toEqual({
      businessId: "b1",
      reason: "The trial is over now",
    });

    // Clearing the choice, and a search that finds nothing.
    fireEvent.change(panel.getByLabelText("Add businesses"), { target: { value: "sun" } });
    fireEvent.click(await panel.findByRole("button", { name: "+ Sunrise Farms" }));
    fireEvent.click(panel.getByRole("button", { name: "clear" }));
    expect(panel.queryByText(/Adding:/)).toBeNull();
  });

  it("shows readers who has it, with nothing to change", async () => {
    api({
      "/api/operations/rollouts/online_payments": {
        businesses: [{ businessId: "b1", name: "", byName: "", reason: "Trial", endsAt: null }],
      },
    });
    render(<RolloutPanel canRun={false} />);
    expect(await screen.findByText("A business")).toBeTruthy();
    expect(screen.getByText("Trial · Fowlex")).toBeTruthy();
    expect(screen.queryByLabelText("Add businesses")).toBeNull();
  });

  it("says why it can't load, and finds nothing on a failed search", async () => {
    api({
      "/api/operations/rollouts/online_payments": refused("Your role can't do this.", undefined, 403),
      "/api/businesses?q=x&size=6": refused("Down", undefined, 500),
    });
    render(<RolloutPanel canRun />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Add businesses"), { target: { value: "x" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(screen.queryByRole("list", { name: "Businesses found" })).toBeNull();
  });
});
