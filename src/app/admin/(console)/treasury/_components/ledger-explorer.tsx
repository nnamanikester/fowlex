"use client";

import * as React from "react";
import Link from "next/link";
import { BookOpenText } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { IdText } from "@/components/kit/id-text";
import { TableSkeleton } from "@/components/kit/skeletons";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { LedgerRow } from "@/lib/wallets/explorer";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

const CATEGORIES = [
  "payment",
  "deposit",
  "payout",
  "withdrawal",
  "subscription",
  "funding",
  "adjustment",
  "reversal",
  "fee",
  "charge",
] as const;
const STATUSES = ["success", "processing", "failed", "cancelled", "reversed"] as const;
const TONES: Record<string, BadgeTone> = {
  success: "success",
  processing: "info",
  failed: "danger",
  cancelled: "neutral",
  reversed: "warning",
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });
const word = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const COLUMNS: Column<LedgerRow>[] = [
  {
    id: "what",
    header: "Movement",
    cell: (r) => (
      <span className="block min-w-0">
        <span className="block truncate font-semibold text-fg">{r.purpose || word(r.category)}</span>
        <IdText value={r.reference} />
      </span>
    ),
    csv: (r) => `${r.purpose || r.category} ${r.reference}`,
  },
  {
    id: "wallet",
    header: "Wallet",
    cell: (r) =>
      r.businessId ? (
        <Link href={`/businesses/${r.businessId}?tab=wallet`} className="font-semibold text-brand-fg hover:underline">
          {r.ownerName}
        </Link>
      ) : (
        <Badge tone="brand">Platform</Badge>
      ),
    csv: (r) => r.ownerName,
  },
  { id: "kind", header: "Kind", cell: (r) => word(r.category), csv: (r) => r.category, hideBelow: "md" },
  {
    id: "status",
    header: "Status",
    cell: (r) => (
      <span title={r.failure || undefined}>
        <Badge tone={TONES[r.status] ?? "neutral"}>{word(r.status)}</Badge>
      </span>
    ),
    csv: (r) => r.status,
  },
  {
    id: "charge",
    header: "Charges",
    cell: (r) => (r.chargeKobo ? formatNaira(r.chargeKobo) : ""),
    csv: (r) => r.chargeKobo / 100,
    align: "right",
    hideBelow: "lg",
  },
  {
    id: "net",
    header: "In or out",
    cell: (r) => (
      <span className={cn("font-semibold", r.netKobo > 0 ? "text-success-fg" : "text-fg")}>
        {r.netKobo > 0 ? "+" : "−"}
        {formatNaira(Math.abs(r.netKobo))}
      </span>
    ),
    csv: (r) => r.netKobo / 100,
    align: "right",
  },
  { id: "at", header: "When", cell: (r) => when(r.at), csv: (r) => r.at, hideBelow: "md" },
];

type Page = { rows: LedgerRow[]; next: string | null };

/**
 * Every wallet's lines, the platform wallet's and each business's (plan step 7.6): search by
 * reference, purpose, counterparty or business; narrow by whose wallet, kind and status; more as
 * you go; CSV of what's loaded. Read only: corrections are reversing entries, on the Overview.
 */
export function LedgerExplorer() {
  const [q, setQ] = React.useState("");
  const [owner, setOwner] = React.useState<"" | "platform" | "business">("");
  const [category, setCategory] = React.useState<"" | (typeof CATEGORIES)[number]>("");
  const [status, setStatus] = React.useState<"" | (typeof STATUSES)[number]>("");
  const [rows, setRows] = React.useState<LedgerRow[] | null>(null);
  const [next, setNext] = React.useState<string | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [more, setMore] = React.useState(false);
  const query = new URLSearchParams(
    Object.entries({ q: q.trim(), owner, category, status }).filter(([, v]) => v),
  ).toString();

  React.useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      authRequest<Page>(`/api/treasury/ledger${query ? `?${query}` : ""}`, "GET")
        .then((page) => {
          if (!live) return;
          setRows(page.rows);
          setNext(page.next);
          setFailure(null);
        })
        .catch((e) => live && setFailure(e as AuthError));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);

  const loadMore = async () => {
    if (!next) return;
    setMore(true);
    try {
      const page = await authRequest<Page>(
        `/api/treasury/ledger?${new URLSearchParams([...new URLSearchParams(query), ["before", next]])}`,
        "GET",
      );
      setRows((r) => [...(r ?? []), ...page.rows]);
      setNext(page.next);
    } finally {
      setMore(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <Input
          type="search"
          aria-label="Search the ledger"
          placeholder="Reference, purpose, business or who was paid"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="max-w-sm"
        />
        <FilterMenu
          label="Wallet"
          value={owner}
          options={[
            { value: "platform", label: "Platform (Paystack)" },
            { value: "business", label: "Businesses" },
          ]}
          onChange={setOwner}
        />
        <FilterMenu
          label="Kind"
          value={category}
          options={CATEGORIES.map((c) => ({ value: c, label: word(c) }))}
          onChange={setCategory}
        />
        <FilterMenu
          label="Status"
          value={status}
          options={STATUSES.map((s) => ({ value: s, label: word(s) }))}
          onChange={setStatus}
        />
      </div>
      {failure && <FormAlert title={failure.message} />}
      {rows ? (
        <>
          <DataTable
            label="Ledger"
            rows={rows}
            columns={COLUMNS}
            getRowId={(r) => r.id}
            search={false}
            pageSize={100}
            density="compact"
            filtered={!!query}
            csv={{ filename: "fowlex-ledger" }}
            empty={
              <EmptyState
                icon={<BookOpenText />}
                title="No money has moved yet"
                description="Every payment in, payout out and correction shows here, on the platform wallet and each business's."
              />
            }
          />
          {next && (
            <div className="flex justify-center">
              <Button variant="secondary" size="sm" loading={more} onClick={loadMore}>
                Show older
              </Button>
            </div>
          )}
        </>
      ) : (
        !failure && <TableSkeleton rows={10} columns={6} />
      )}
    </div>
  );
}
