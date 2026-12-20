"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import type { SupportContacts } from "@/lib/help/contact-links";

/**
 * How businesses reach Fowlex from the app's Help menu (support.reply): a WhatsApp number and an
 * email. Either left empty isn't offered in the app; "Send us a message" always is. Audited.
 */
export function SupportSettings({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const [saved, setSaved] = React.useState<SupportContacts | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [whatsapp, setWhatsapp] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    authRequest<{ contacts: SupportContacts }>("/api/settings/support", "GET")
      .then((r) => {
        if (!live) return;
        setSaved(r.contacts);
        setWhatsapp(r.contacts.whatsapp ? `+${r.contacts.whatsapp}` : "");
        setEmail(r.contacts.email);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const changed =
    !!saved && (whatsapp.replace(/[\s()+-]/g, "") !== saved.whatsapp || email.trim().toLowerCase() !== saved.email);
  React.useEffect(() => onDirty?.(changed), [changed, onDirty]);
  return (
    <Panel
      label="Support"
      title="Support"
      description="How businesses reach Fowlex from Help in the app. Leave one empty and it isn't offered."
    >
      {failure && <FormAlert title={failure.message} />}
      {!saved && !failure && <p className="text-sm text-fg-muted">Loading…</p>}
      {saved && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setProblem(null);
            setDone(false);
            try {
              const r = await authRequest<{ contacts: SupportContacts }>("/api/settings/support", "PATCH", {
                whatsapp,
                email,
                reason,
              });
              setSaved(r.contacts);
              setReason("");
              setDone(true);
            } catch (err) {
              setProblem(asProblem(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <Field
            id="support-whatsapp"
            label="WhatsApp number"
            hint="With the country code. “Chat on WhatsApp” opens a chat with it, naming the business."
            error={error("whatsapp")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="tel"
                placeholder="+234 801 234 5678"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
              />
            )}
          </Field>
          <Field
            id="support-email"
            label="Support email"
            hint="“Email us” writes to it, and each message sent from the app is copied to it."
            error={error("email")}
          >
            {(a11y) => (
              <Input
                {...a11y}
                type="email"
                placeholder="support@fowlex.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            )}
          </Field>
          {changed && (
            <Field id="support-reason" label="Why" hint="Kept in the audit log with your name." error={error("reason")}>
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          )}
          <div className="flex items-center justify-end gap-3">
            {done && (
              <p role="status" className="text-sm text-success-fg">
                Saved.
              </p>
            )}
            <Button type="submit" loading={busy} disabled={!changed}>
              Save support contacts
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}

const PRIORITIES = [
  { key: "urgent", label: "Urgent" },
  { key: "high", label: "High" },
  { key: "normal", label: "Normal" },
  { key: "low", label: "Low" },
] as const;

/**
 * How soon Fowlex answers a message, in hours by its priority (support.reply, a reason, audited):
 * the Support inbox's timers count down from when it became Fowlex's turn.
 */
export function SlaSettings({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const [saved, setSaved] = React.useState<Record<string, number> | null>(null);
  const [values, setValues] = React.useState<Record<string, string>>({});
  const [reason, setReason] = React.useState("");
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = React.useState(false);

  React.useEffect(() => {
    let live = true;
    authRequest<{ targets: Record<string, number> }>("/api/settings/support/sla", "GET")
      .then((r) => {
        if (!live) return;
        setSaved(r.targets);
        setValues(Object.fromEntries(Object.entries(r.targets).map(([k, v]) => [k, String(v)])));
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  const changed = !!saved && PRIORITIES.some((p) => String(saved[p.key]) !== values[p.key]);
  React.useEffect(() => onDirty?.(changed), [changed, onDirty]);
  return (
    <Panel
      label="Reply targets"
      title="Reply targets"
      description="How many hours Fowlex has to answer, by priority. The Support inbox counts down from each message, and from each time the person writes again."
    >
      {failure && <FormAlert title={failure.message} />}
      {!saved && !failure && <p className="text-sm text-fg-muted">Loading…</p>}
      {saved && (
        <form
          noValidate
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setProblem(null);
            setDone(false);
            try {
              const r = await authRequest<{ targets: Record<string, number> }>("/api/settings/support/sla", "PATCH", {
                ...Object.fromEntries(PRIORITIES.map((p) => [p.key, Number(values[p.key])])),
                reason,
              });
              setSaved(r.targets);
              setReason("");
              setDone(true);
            } catch (err) {
              setProblem(asProblem(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <div className="grid gap-4 sm:grid-cols-4">
            {PRIORITIES.map((p) => (
              <Field
                key={p.key}
                id={`sla-${p.key}`}
                label={`${p.label} (hours)`}
                error={problem?.field === p.key ? problem.message : null}
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    value={values[p.key] ?? ""}
                    onChange={(e) => setValues({ ...values, [p.key]: e.target.value.replace(/[^\d.]/g, "") })}
                  />
                )}
              </Field>
            ))}
          </div>
          {changed && (
            <Field
              id="sla-reason"
              label="Why"
              hint="Kept in the audit log with your name."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          )}
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <div className="flex items-center justify-end gap-3">
            {done && (
              <p role="status" className="text-sm text-success-fg">
                Saved.
              </p>
            )}
            <Button type="submit" loading={busy} disabled={!changed}>
              Save reply targets
            </Button>
          </div>
        </form>
      )}
    </Panel>
  );
}
