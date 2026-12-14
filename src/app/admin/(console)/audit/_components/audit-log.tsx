"use client";

import * as React from "react";
import { ScrollText } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { DateRangePicker, EmptyState, FilterMenu } from "@/components/kit";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Input } from "@/components/ui/input";
import { actionLabel, LOGGED_ACTIONS, type LoggedAction } from "@/lib/admin/labels";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { type DateRange, presetRange } from "@/lib/dates";
import { useToday } from "@/lib/use-today";

export type AuditRow = {
  id: string;
  at: string;
  admin: { id: string | null; name: string; email: string };
  action: string;
  kind: string | null;
  target: { businessId: string | null; businessName: string | null; type: string | null; id: string | null };
  before: unknown;
  after: unknown;
  reason: string;
  ip: string | null;
  userAgent: string | null;
};
type Staff = { id: string; name: string; email: string };
type Answer = { rows: AuditRow[]; limited: boolean; staff: Staff[] };

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Lagos" }).format(
    new Date(iso),
  );
/** A value as it was, short: `₦` amounts stay kobo here (the raw record), on purpose. */
const brief = (value: unknown) => (value === null || value === undefined ? "" : JSON.stringify(value));
const change = (row: AuditRow) =>
  row.before === null && row.after === null ? "" : `${brief(row.before) || "—"} → ${brief(row.after) || "—"}`;

const COLUMNS: Column<AuditRow>[] = [
  {
    id: "at",
    header: "When",
    cell: (r) => <span className="whitespace-nowrap">{when(r.at)}</span>,
    sortValue: (r) => r.at,
    csv: (r) => r.at,
  },
  {
    id: "staff",
    header: "Staff",
    cell: (r) => (
      <span className="block min-w-0">
        <span className="block truncate font-semibold text-fg">{r.admin.name || "Unknown"}</span>
        <span className="block truncate text-xs text-fg-subtle">{r.admin.email}</span>
      </span>
    ),
    sortValue: (r) => r.admin.name,
    csv: (r) => `${r.admin.name} <${r.admin.email}>`,
  },
  {
    id: "action",
    header: "Action",
    cell: (r) => (
      <span>
        {actionLabel(r.action)}
        {r.kind && <span className="text-fg-subtle"> ({r.kind.replace(/_/g, " ")})</span>}
      </span>
    ),
    sortValue: (r) => r.action,
    csv: (r) => (r.kind ? `${r.action} (${r.kind})` : r.action),
  },
  {
    id: "business",
    header: "Business",
    cell: (r) =>
      r.target.businessName ??
      (r.target.businessId ? <code className="font-mono text-xs">{r.target.businessId}</code> : "—"),
    sortValue: (r) => r.target.businessName ?? "",
    csv: (r) => r.target.businessName ?? r.target.businessId ?? "",
    hideBelow: "md",
  },
  {
    id: "change",
    header: "Change",
    cell: (r) =>
      change(r) ? (
        <code className="block max-w-[22rem] truncate font-mono text-xs" title={change(r)}>
          {change(r)}
        </code>
      ) : (
        "—"
      ),
    csv: (r) => change(r),
    hideBelow: "lg",
  },
  { id: "reason", header: "Reason", cell: (r) => r.reason || "—", csv: (r) => r.reason, hideBelow: "md" },
  {
    id: "from",
    header: "From",
    cell: (r) => <span className="font-mono text-xs">{r.ip ?? "—"}</span>,
    csv: (r) => `${r.ip ?? ""} ${r.userAgent ?? ""}`.trim(),
    defaultHidden: true,
  },
];

/**
 * The admin audit log as a table: who did what, to which business, before and after, and why.
 * Filter by staff member, action, business and days; the table's own search covers the rest.
 */
export function AuditLog() {
  const today = useToday();
  const [admin, setAdmin] = React.useState("");
  const [action, setAction] = React.useState<LoggedAction | "">("");
  const [business, setBusiness] = React.useState("");
  const [typed, setTyped] = React.useState("");
  const [picked, setRange] = React.useState<DateRange | null>(null);
  const range = picked ?? (today ? presetRange("last-30", today) : null);
  const [answer, setAnswer] = React.useState<Answer | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    if (!range) return;
    const params = new URLSearchParams({
      ...(admin && { admin }),
      ...(action && { action }),
      ...(business && { business }),
      from: range.from,
      to: range.to,
    });
    let live = true;
    authRequest<Answer>(`/api/audit?${params}`, "GET")
      .then((result) => {
        if (!live) return;
        setAnswer(result);
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [admin, action, business, range?.from, range?.to]); // eslint-disable-line react-hooks/exhaustive-deps

  const filtered = Boolean(admin || action || business);
  return (
    <div className="space-y-4">
      {failure && <FormAlert title={failure.message} />}
      {answer?.limited && (
        <FormAlert tone="info" title="Showing the newest 500.">
          Narrow the filters or the days to see further back.
        </FormAlert>
      )}
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          setBusiness(typed.trim());
        }}
      >
        {range && <DateRangePicker value={range} onChange={setRange} />}
        <FilterMenu
          label="Staff"
          value={admin}
          onChange={setAdmin}
          options={(answer?.staff ?? []).map((s) => ({ value: s.id, label: s.name }))}
          anyLabel="Anyone"
        />
        <FilterMenu
          label="Action"
          value={action}
          onChange={setAction}
          options={LOGGED_ACTIONS.map((a) => ({ value: a, label: actionLabel(a) }))}
          anyLabel="Any action"
        />
        <label className="flex min-w-0 items-center gap-2">
          <span className="sr-only">Business id</span>
          <Input
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => setBusiness(typed.trim())}
            placeholder="Business id"
            spellCheck={false}
            className="h-9 min-h-9 w-56 max-w-full rounded-xl py-1 font-mono text-sm"
          />
        </label>
      </form>
      {answer ? (
        <DataTable
          label="Admin audit log"
          rows={answer.rows}
          columns={COLUMNS}
          getRowId={(r) => r.id}
          searchPlaceholder="Search the log"
          csv={{ filename: "fowlex-admin-audit" }}
          filtered={filtered}
          pageSize={50}
          empty={
            <EmptyState
              icon={<ScrollText />}
              title="Nothing in these days"
              description="Try a longer stretch of days."
            />
          }
        />
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading the log…</p>
      )}
    </div>
  );
}
