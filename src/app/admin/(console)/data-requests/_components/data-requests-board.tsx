"use client";

import * as React from "react";
import Link from "next/link";
import { FileArchive, FileDown, Trash2 } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { type FoundBusiness, useBusinessSearch } from "../../../_components/use-business-search";
import type { DataRequestView } from "@/lib/admin/data-requests";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress, useLoaded } from "@/components/tables/use-paged";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

type Found = FoundBusiness;
const KINDS = [
  { id: "all", label: "All" },
  { id: "export", label: "Copies" },
  { id: "deletion", label: "Deletions" },
] as const;
type Kind = (typeof KINDS)[number]["id"];
type Requests = Paged<DataRequestView> & { counts: Record<Kind, number> };
const SIZE = 25;
const DELETION: Record<string, { label: string; tone: BadgeTone }> = {
  scheduled: { label: "Deletion scheduled", tone: "warning" },
  paused: { label: "Deletion paused", tone: "neutral" },
  due: { label: "Deletion due", tone: "danger" },
  stopped: { label: "Deletion stopped", tone: "neutral" },
  done: { label: "Deleted", tone: "neutral" },
};
const day = (iso: string) =>
  new Date(iso).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "Africa/Lagos",
  });

/**
 * Asks for the export and saves the .zip it answers with (a CSV per kind of record, and the JSON),
 * under the name the server gives it, to send to the business. A refusal is thrown as any other.
 */
async function exportZip(body: Record<string, unknown>) {
  const response = await fetch("/api/data-requests", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw {
      status: response.status,
      code: data?.error?.code ?? "unknown",
      message: data?.error?.message ?? "Fowlex couldn't make the export. Try again.",
      field: data?.error?.field,
    } satisfies AuthError;
  }
  const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? "fowlex-export.zip";
  const url = URL.createObjectURL(await response.blob());
  const a = Object.assign(document.createElement("a"), { href: url, download: name });
  a.click();
  URL.revokeObjectURL(url);
}

/**
 * A business's requests about its data (plan step 7.9): a copy of everything it keeps (data.export),
 * or its data deleted (data.delete, 30 days' notice then a second confirmation on its page); each
 * recorded with who asked and how.
 */
export function DataRequestsBoard({ canExport, canDelete }: { canExport: boolean; canDelete: boolean }) {
  const { params, go } = useAddress();
  const page = pageIn(params);
  const kind = KINDS.some((k) => k.id === params.get("kind")) ? (params.get("kind") as Kind) : "all";
  const url = `/api/data-requests?${new URLSearchParams({
    page: String(page),
    size: String(SIZE),
    ...(kind !== "all" && { kind }),
  })}`;
  const { data, stale, failure, reload } = useLoaded<Requests>(url);
  const requests = data?.rows;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <Panel
        label="Requests"
        title="Requests"
        description="Every request about a business's data, newest first."
        actions={
          <Segmented
            label="Kind of request"
            size="sm"
            value={kind}
            onChange={(next) => go({ kind: next === "all" ? undefined : next, page: undefined })}
            options={KINDS.map((k) => ({
              value: k.id,
              label: data ? `${k.label} ${data.counts[k.id].toLocaleString("en-NG")}` : k.label,
            }))}
          />
        }
        footer={
          data &&
          data.total > data.size && (
            <ServerPager page={data.page} size={data.size} total={data.total} onPage={(p) => go({ page: p })} />
          )
        }
        flush
      >
        {failure ? (
          <div className="p-5">
            <FormAlert title={failure.message} />
          </div>
        ) : !requests ? (
          <TableSkeleton rows={4} columns={3} />
        ) : requests.length ? (
          <ul className={cn("divide-y divide-line", stale && "opacity-60 transition-opacity")} aria-busy={stale}>
            {requests.map((r) => (
              <li key={r.id} className="flex items-start gap-3 px-5 py-4 text-sm">
                {r.kind === "export" ? (
                  <FileDown className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
                ) : (
                  <Trash2 className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
                )}
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="flex flex-wrap items-center gap-2">
                    <Link href={`/businesses/${r.businessId}`} className="font-semibold text-brand-fg hover:underline">
                      {r.businessName || "A business"}
                    </Link>
                    {r.kind === "export" ? (
                      <Badge tone="info">Copy sent</Badge>
                    ) : (
                      r.deletion && (
                        <Badge tone={DELETION[r.deletion.status]?.tone ?? "neutral"}>
                          {DELETION[r.deletion.status]?.label ?? r.deletion.status}
                        </Badge>
                      )
                    )}
                  </p>
                  <p className="text-fg">
                    {r.kind === "export"
                      ? `A copy of its data: ${counted(r.records ?? 0, "record")}.`
                      : `Its data deleted${r.deletion ? `, on ${day(r.deletion.scheduledFor)} once confirmed` : ""}.`}
                  </p>
                  <p className="text-xs text-fg-muted">
                    Asked by {r.requestedBy} · handled by {r.byName || "Fowlex"} on {day(r.at)}
                  </p>
                  {r.note && <p className="text-xs text-fg-muted">{r.note}</p>}
                </div>
              </li>
            ))}
          </ul>
        ) : kind !== "all" ? (
          <EmptyState
            icon={<FileArchive />}
            title={kind === "export" ? "No copies sent yet" : "No deletions asked for yet"}
            description="Choose All to see every request."
          />
        ) : (
          <EmptyState
            icon={<FileArchive />}
            title="No requests yet"
            description="When a business asks for a copy of its data, or for it to be deleted, it's handled and recorded here."
          />
        )}
      </Panel>
      {(canExport || canDelete) && (
        <NewRequest canExport={canExport} canDelete={canDelete} onDone={() => void reload()} />
      )}
    </div>
  );
}

function NewRequest({ canExport, canDelete, onDone }: { canExport: boolean; canDelete: boolean; onDone: () => void }) {
  const [kind, setKind] = React.useState<"export" | "deletion">(canExport ? "export" : "deletion");
  const [q, setQ] = React.useState("");
  const [business, setBusiness] = React.useState<Found | null>(null);
  const [requestedBy, setRequestedBy] = React.useState("");
  const [note, setNote] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [confirmName, setConfirmName] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);

  const found = useBusinessSearch(business ? "" : q);

  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!business) return setProblem({ message: "Choose the business first.", field: "businessId" });
    setBusy(true);
    setProblem(null);
    try {
      if (kind === "export") {
        await exportZip({ kind, businessId: business.id, requestedBy, note });
        done("Exported: the .zip is in your downloads");
      } else {
        await authRequest("/api/data-requests", "POST", {
          kind,
          businessId: business.id,
          requestedBy,
          note,
          reason,
          confirmName,
        });
        done("Deletion scheduled, 30 days from now");
      }
      setBusiness(null);
      setQ("");
      setRequestedBy("");
      setNote("");
      setReason("");
      setConfirmName("");
      onDone();
    } catch (err) {
      setProblem(asProblem(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Handle a request"
      title="Handle a request"
      description="Check who's asking is the business's owner before sending anything."
    >
      <form noValidate className="space-y-4" onSubmit={submit}>
        {problem && !problem.field && <FormAlert title={problem.message} />}
        {canExport && canDelete && (
          <Segmented
            label="What they asked for"
            value={kind}
            onChange={setKind}
            options={[
              { value: "export", label: "A copy of their data" },
              { value: "deletion", label: "Their data deleted" },
            ]}
          />
        )}
        <div className="space-y-2">
          <Field
            id="request-business"
            label="Business"
            hint="Find by name, owner or email."
            error={error("businessId")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="search"
                value={business ? business.name : q}
                onChange={(e) => {
                  setBusiness(null);
                  setQ(e.target.value);
                }}
              />
            )}
          </Field>
          {found.length > 0 && (
            <ul aria-label="Businesses found" className="flex flex-wrap gap-2">
              {found.map((f) => (
                <li key={f.id}>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setBusiness(f);
                      // The button goes once chosen: keep the place on the field.
                      document.getElementById("request-business")?.focus();
                    }}
                  >
                    {f.name}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <Field
          id="request-by"
          label="Who asked, and how"
          hint="“Ada Obi, owner, by email”."
          error={error("requestedBy")}
        >
          {(a11y) => <Input {...a11y} value={requestedBy} onChange={(e) => setRequestedBy(e.target.value)} />}
        </Field>
        {kind === "deletion" && (
          <>
            <Field id="request-reason" label="Why" hint="At least 10 characters." error={error("reason")}>
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            <Field
              id="request-confirm"
              label="Type the business's name to confirm"
              hint="It's deleted 30 days from now, after a second confirmation on its page; paying stops it."
              error={error("confirmName")}
            >
              {(a11y) => <Input {...a11y} value={confirmName} onChange={(e) => setConfirmName(e.target.value)} />}
            </Field>
          </>
        )}
        <Field id="request-note" label="Note (optional)" error={error("note")}>
          {(a11y) => <Textarea {...a11y} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        <Button type="submit" loading={busy} variant={kind === "deletion" ? "danger" : "primary"} className="w-full">
          {kind === "export" ? "Export their data" : "Schedule the deletion"}
        </Button>
      </form>
    </Panel>
  );
}
