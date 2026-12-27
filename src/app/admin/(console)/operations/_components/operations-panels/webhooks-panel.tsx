"use client";

import * as React from "react";
import { CircleCheck, RotateCw, Webhook } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { FilterMenu } from "@/components/kit/filter-menu";
import { IdText } from "@/components/kit/id-text";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ServerPager } from "@/components/tables/server-pager";
import { pageIn, useAddress } from "@/components/tables/use-paged";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { WebhookView } from "@/lib/operations/service";

import { queryOf, when } from "./helpers";
import { Loading } from "./loading";
import { useOperations } from "./use-operations";

const WEBHOOK_TONES: Record<WebhookView["state"], BadgeTone> = {
  handled: "success",
  failed: "danger",
  waiting: "warning",
};

/** Paystack's events as they came; the ones that failed or never finished can be replayed. */
export function WebhooksPanel({ canRun }: { canRun: boolean }) {
  const { params, go } = useAddress();
  const only = params.get("webhooks") === "failed" ? "failed" : "";
  const page = pageIn(params, "webhooksPage");
  const { state, failure, reload } = useOperations(queryOf({ webhooks: only, webhooksPage: page }));
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  if (!state) return <Loading failure={failure} />;
  const replay = async (w: WebhookView) => {
    setBusy(w.id);
    setProblem(null);
    try {
      await authRequest(`/api/operations/webhooks/${w.id}`, "POST");
      done("Replayed: it went through");
    } catch (e) {
      setProblem((e as AuthError).message);
    } finally {
      setBusy(null);
      reload();
    }
  };
  return (
    <Panel
      label="Paystack webhooks"
      title="Paystack webhooks"
      description="Each event Paystack sent, newest first. Replaying one that failed confirms it with Paystack and records each payment once."
      actions={
        <FilterMenu
          label="Show"
          value={only}
          options={[{ value: "failed", label: "Failed or waiting" }]}
          onChange={(next) => go({ webhooks: next, webhooksPage: undefined })}
        />
      }
      footer={
        state.webhooks.total > state.webhooks.size && (
          <ServerPager
            page={state.webhooks.page}
            size={state.webhooks.size}
            total={state.webhooks.total}
            onPage={(p) => go({ webhooksPage: p })}
          />
        )
      }
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem} />
        </div>
      )}
      {state.webhooks.rows.length ? (
        <ul className="divide-y divide-line">
          {state.webhooks.rows.map((w) => (
            <li key={w.id} className="flex flex-wrap items-start justify-between gap-3 px-5 py-3 text-sm">
              <span className="min-w-0 flex-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-semibold text-fg">{w.event || "Unnamed event"}</span>
                  <Badge tone={WEBHOOK_TONES[w.state]}>
                    {w.state === "handled" ? "Handled" : w.state === "failed" ? "Failed" : "Waiting"}
                  </Badge>
                </span>
                <span className="flex flex-wrap items-center gap-x-2 text-fg-muted">
                  {w.reference && <IdText value={w.reference} />}
                  <span>{when(w.at)}</span>
                </span>
                {w.error && <span className="block text-danger-fg">{w.error}</span>}
              </span>
              {canRun && w.state !== "handled" && (
                <Button variant="secondary" size="sm" loading={busy === w.id} onClick={() => replay(w)}>
                  <RotateCw aria-hidden />
                  Replay
                </Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState
          icon={only ? <CircleCheck /> : <Webhook />}
          title={only ? "Nothing to replay" : "No events yet"}
          description={
            only
              ? "Every event Paystack sent went through."
              : "Paystack's events (payments, transfers) show here as they arrive."
          }
        />
      )}
    </Panel>
  );
}

// ---------------------------------------------------------------------------------------------
