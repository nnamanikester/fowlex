"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { FilterMenu } from "@/components/kit/filter-menu";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { type FoundBusiness, useBusinessSearch } from "../../../../_components/use-business-search";
import type { RolloutRow } from "@/lib/operations/service";
import { FEATURE_KEYS, FEATURES } from "@/lib/plans/features";
import { counted } from "@/lib/words";

import { when } from "./helpers";

const ROLLOUT_FEATURES = FEATURE_KEYS.filter((k) => !FEATURES[k].core);
type Found = FoundBusiness;

/** A feature tried with some businesses first: who has it beyond their plan, adding and taking out. */
export function RolloutPanel({ canRun }: { canRun: boolean }) {
  const [key, setKey] = React.useState<string>(ROLLOUT_FEATURES[0]);
  const [loaded, setLoaded] = React.useState<{ key: string; rows: RolloutRow[] } | null>(null);
  const rows = loaded?.key === key ? loaded.rows : null;
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [q, setQ] = React.useState("");
  const [chosen, setChosen] = React.useState<Found[]>([]);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<{ businesses: RolloutRow[] }>(`/api/operations/rollouts/${key}`, "GET")
      .then((r) => live && setLoaded({ key, rows: r.businesses }))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [key]);

  const found = useBusinessSearch(q);

  const change = async (method: "POST" | "DELETE", body: Record<string, unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      const r = await authRequest<{ businesses: RolloutRow[] }>(`/api/operations/rollouts/${key}`, method, body);
      setLoaded({ key, rows: r.businesses });
      setChosen([]);
      setReason("");
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Try a feature with some businesses first"
      title="Try a feature with some businesses first"
      description="Switched on for the businesses chosen, whatever their plan; each change is kept with its reason."
      actions={
        <FilterMenu
          label="Feature"
          value={key}
          options={ROLLOUT_FEATURES.map((k) => ({ value: k, label: FEATURES[k].label }))}
          onChange={(v) => v && setKey(v)}
        />
      }
    >
      <div className="space-y-5">
        {failure && <FormAlert title={failure.message} />}
        {problem && !problem.field && <FormAlert title={problem.message} />}
        {!rows ? (
          !failure && <TableSkeleton rows={2} columns={2} />
        ) : rows.length ? (
          <ul className="divide-y divide-line rounded-lg border border-line">
            {rows.map((r) => (
              <li key={r.businessId} className="flex items-start justify-between gap-3 px-4 py-3 text-sm">
                <span className="min-w-0">
                  <span className="block font-semibold text-fg">{r.name || "A business"}</span>
                  <span className="block text-fg-muted">
                    {r.reason} · {r.byName || "Fowlex"}
                    {r.endsAt ? ` · until ${when(r.endsAt)}` : ""}
                  </span>
                </span>
                {canRun && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy || reason.trim().length < 10}
                    title={reason.trim().length < 10 ? "Say why below first" : undefined}
                    onClick={() => change("DELETE", { businessId: r.businessId, reason })}
                    aria-label={`Take ${r.name} out`}
                  >
                    Take out
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-fg-muted">
            {FEATURES[key as keyof typeof FEATURES].label} isn&apos;t on for any business beyond its plan.
          </p>
        )}
        {canRun && (
          <div className="space-y-3 border-t border-line pt-4">
            <Field id="rollout-find" label="Add businesses" hint="Find by name, owner or email.">
              {(a11y) => (
                <Input
                  {...a11y}
                  type="search"
                  placeholder="Harbour Birds"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              )}
            </Field>
            {found.length > 0 && (
              <ul aria-label="Businesses found" className="flex flex-wrap gap-2">
                {found
                  .filter((f) => !chosen.some((c) => c.id === f.id))
                  .map((f) => (
                    <li key={f.id}>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => {
                          setChosen((c) => [...c, f]);
                          // The button goes once chosen: keep the place on the search.
                          document.getElementById("rollout-find")?.focus();
                        }}
                      >
                        + {f.name}
                      </Button>
                    </li>
                  ))}
              </ul>
            )}
            {chosen.length > 0 && (
              <p className="text-sm text-fg">
                Adding: {chosen.map((c) => c.name).join(", ")}{" "}
                <button type="button" className="text-brand-fg underline" onClick={() => setChosen([])}>
                  clear
                </button>
              </p>
            )}
            <Field
              id="rollout-reason"
              label="Why"
              hint="At least 10 characters; kept with each change."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            <Button
              loading={busy}
              disabled={!chosen.length}
              onClick={() => change("POST", { businessIds: chosen.map((c) => c.id), reason })}
            >
              Switch it on for {chosen.length ? counted(chosen.length, "business", "businesses") : "them"}
            </Button>
          </div>
        )}
      </div>
    </Panel>
  );
}
