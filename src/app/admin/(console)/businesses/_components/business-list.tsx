"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

import { FormAlert } from "@/components/auth";
import { type Column, DataTable } from "@/components/tables/data-table";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";

export type BusinessRow = {
  id: string;
  name: string;
  slug: string;
  status: "active" | "suspended" | "closed";
  plan: { name: string; version: number } | null;
  createdAt: string | null;
};

const COLUMNS: Column<BusinessRow>[] = [
  {
    id: "name",
    header: "Business",
    cell: (b) => (
      <span className="block min-w-0">
        <Link href={`/businesses/${b.id}`} className="block truncate font-semibold text-fg hover:underline">
          {b.name}
        </Link>
        <span className="block truncate font-mono text-xs text-fg-subtle">{b.slug}</span>
      </span>
    ),
    sortValue: (b) => b.name,
    csv: (b) => b.name,
  },
  {
    id: "plan",
    header: "Plan",
    cell: (b) => (b.plan ? `${b.plan.name} (v${b.plan.version})` : "Default plan"),
    sortValue: (b) => b.plan?.name ?? "",
    csv: (b) => b.plan?.name ?? "",
  },
  {
    id: "status",
    header: "Status",
    cell: (b) =>
      b.status === "active" ? <Badge tone="success">Active</Badge> : <Badge tone="warning">{b.status}</Badge>,
    csv: (b) => b.status,
    hideBelow: "md",
  },
];

/** The businesses, searched by name on the server as you type. */
export function BusinessList() {
  const router = useRouter();
  const [q, setQ] = React.useState("");
  const [rows, setRows] = React.useState<BusinessRow[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  React.useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      authRequest<{ businesses: BusinessRow[] }>(`/api/businesses?q=${encodeURIComponent(q.trim())}`, "GET")
        .then((result) => {
          if (!live) return;
          setRows(result.businesses);
          setFailure(null);
        })
        .catch((e) => live && setFailure(e as AuthError));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q]);

  return (
    <div className="space-y-4">
      <Input
        type="search"
        aria-label="Search businesses by name"
        placeholder="Search businesses by name"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        className="max-w-sm"
      />
      {failure && <FormAlert title={failure.message} />}
      {rows ? (
        <DataTable
          label="Businesses"
          rows={rows}
          columns={COLUMNS}
          getRowId={(b) => b.id}
          search={false}
          rowLabel={(b) => `Open ${b.name}`}
          onRowClick={(b) => router.push(`/businesses/${b.id}`)}
          filtered={!!q.trim()}
        />
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading the businesses…</p>
      )}
    </div>
  );
}
