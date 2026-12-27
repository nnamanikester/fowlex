"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit/panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { asProblem, authRequest } from "@/lib/auth/client";

import { when } from "./helpers";
import { Loading } from "./loading";
import { useOperations } from "./use-operations";

/** The maintenance notice across the app: up, with until when, or down. */
export function MaintenancePanel({ canRun }: { canRun: boolean }) {
  const { state, failure, reload } = useOperations();
  const [message, setMessage] = React.useState("");
  const [until, setUntil] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  if (!state) return <Loading failure={failure} />;
  const m = state.maintenance;
  const save = async (body: Record<string, unknown>) => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/operations/maintenance", "PATCH", body);
      setMessage("");
      setUntil("");
      reload();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      label="Maintenance notice"
      title="Maintenance notice"
      description="A line across the top of the app for every business, while Fowlex works on something."
    >
      {m ? (
        <div className="space-y-3">
          <p className="rounded-lg border border-warning-line bg-warning-subtle px-4 py-3 text-sm text-warning-fg">
            {m.message}
          </p>
          <p className="text-sm text-fg-muted">
            Up since {when(m.at)} by {m.byName}, {m.until ? `until ${when(m.until)}` : "until taken down"}.
          </p>
          {problem && <FormAlert title={problem.message} />}
          {canRun && (
            <Button variant="secondary" loading={busy} onClick={() => save({ off: true })}>
              Take it down
            </Button>
          )}
        </div>
      ) : canRun ? (
        <form
          noValidate
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            save({ message, until: until ? new Date(until).toISOString() : "" });
          }}
        >
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <Field
            id="maintenance-message"
            label="What businesses see"
            hint="One calm line: what's happening, and what still works."
            error={problem?.field === "message" ? problem.message : null}
          >
            {(a11y) => (
              <Input
                {...a11y}
                maxLength={300}
                placeholder="Payments may be slow for an hour. Everything you record is saved."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
              />
            )}
          </Field>
          <Field
            id="maintenance-until"
            label="Until (optional)"
            hint="Lagos time. Left empty, it stays until taken down."
            error={problem?.field === "until" ? problem.message : null}
          >
            {(a11y) => (
              <Input {...a11y} type="datetime-local" value={until} onChange={(e) => setUntil(e.target.value)} />
            )}
          </Field>
          <Button type="submit" loading={busy}>
            Put it up
          </Button>
        </form>
      ) : (
        <p className="text-sm text-fg-muted">No notice is up.</p>
      )}
    </Panel>
  );
}
