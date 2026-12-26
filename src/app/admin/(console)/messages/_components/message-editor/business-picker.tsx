"use client";

import * as React from "react";
import { Search, X } from "lucide-react";

import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { useBusinessSearch } from "../../../../_components/use-business-search";

/** Named businesses: found by name, owner or email, shown as chips. */
export function BusinessPicker({
  chosen,
  onChange,
  error,
}: {
  chosen: { id: string; name: string }[];
  onChange: (b: { id: string; name: string }[]) => void;
  error: string | null;
}) {
  const [q, setQ] = React.useState("");
  const found = useBusinessSearch(q).filter((b) => !chosen.some((c) => c.id === b.id));
  return (
    <div className="space-y-2">
      {chosen.length > 0 && (
        <ul aria-label="Chosen businesses" className="flex flex-wrap gap-2">
          {chosen.map((b) => (
            <li
              key={b.id}
              className="inline-flex items-center gap-1 rounded-full bg-brand-subtle px-3 py-1 text-sm text-brand-fg"
            >
              {b.name}
              <button
                type="button"
                aria-label={`Remove ${b.name}`}
                onClick={() => onChange(chosen.filter((c) => c.id !== b.id))}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field id="msg-business" label="Add a business">
        {(a11y) => (
          <div className="relative">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
              aria-hidden
            />
            <Input
              {...a11y}
              className="pl-9"
              placeholder="Search by name, owner or email"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
          </div>
        )}
      </Field>
      {found.length > 0 && (
        <ul aria-label="Businesses found" className="divide-y divide-line rounded-xl border border-line">
          {found.map((b) => (
            <li key={b.id}>
              <button
                type="button"
                className="focus-ring w-full px-3 py-2 text-left text-sm hover:bg-surface-subtle"
                onClick={() => {
                  onChange([...chosen, b]);
                  setQ("");
                }}
              >
                {b.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-danger-fg">{error}</p>}
    </div>
  );
}
