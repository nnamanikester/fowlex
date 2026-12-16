"use client";

import * as React from "react";
import Link from "next/link";
import { ChevronLeft, ExternalLink, Send } from "lucide-react";

import { STATUS_TONES } from "./support-inbox";
import { useCrumb } from "../../../_components/crumb";
import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import type { InboxThread } from "@/lib/help/support-admin";
import { STATUS_LABELS, SUPPORT_STATUSES, type SupportStatus } from "@/lib/help/support-topics";
import { cn } from "@/lib/utils";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

/**
 * One conversation (support.reply): who asked, from which business, page and plan, with their
 * browser and the app's version; the thread; a reply box (emailed to them from Fowlex, kept here);
 * its status, who's on it, and notes only staff see.
 */
export function SupportThread({ id }: { id: string }) {
  const [thread, setThread] = React.useState<InboxThread | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [reply, setReply] = React.useState("");
  const [note, setNote] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const [done, setDone] = React.useState<string | null>(null);
  useCrumb(thread?.businessName);

  React.useEffect(() => {
    let live = true;
    authRequest<{ request: InboxThread }>(`/api/support/${id}`, "GET")
      .then((r) => live && setThread(r.request))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id]);

  if (failure) return <FormAlert title={failure.message} />;
  if (!thread) return <p className="text-sm text-fg-muted">Loading the message…</p>;

  const act = async (what: string, send: () => Promise<{ request: InboxThread }>, after?: () => void) => {
    setBusy(what);
    setProblem(null);
    setDone(null);
    try {
      setThread((await send()).request);
      after?.();
      setDone(what);
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };
  const answer = (resolve: boolean) =>
    act(
      resolve ? "resolve" : "reply",
      () => authRequest(`/api/support/${id}/reply`, "POST", { text: reply, resolve }),
      () => setReply(""),
    );
  const change = (what: string, body: Record<string, unknown>, after?: () => void) =>
    act(what, () => authRequest(`/api/support/${id}`, "PATCH", body), after);
  const error = (field: string) => (problem?.field === field ? problem.message : null);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link
          href="/support"
          className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
        >
          <ChevronLeft className="size-4" aria-hidden />
          Support
        </Link>
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-fg-heading">{thread.topic}</h1>
          <Badge tone={STATUS_TONES[thread.status]} dot>
            {STATUS_LABELS[thread.status]}
          </Badge>
          <span className="font-mono text-sm text-fg-subtle">{thread.number}</span>
        </div>
      </div>
      {problem && !problem.field && <FormAlert title={problem.message} />}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <div className="space-y-6">
          <Panel label="Conversation" title="Conversation">
            <ol className="space-y-3">
              {thread.messages.map((m) => {
                const staff = m.from === "staff";
                return (
                  <li key={m.id} className={cn("flex", staff ? "justify-end" : "justify-start")}>
                    <div
                      className={cn(
                        "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[15px] leading-6",
                        staff
                          ? "rounded-br-md bg-admin-subtle text-fg"
                          : "rounded-bl-md border border-line bg-surface-subtle text-fg",
                      )}
                    >
                      <p className="mb-0.5 text-xs font-semibold text-fg-subtle">
                        {staff ? `${m.byName}, Fowlex` : m.byName} · {WHEN.format(new Date(m.at))}
                      </p>
                      <p className="whitespace-pre-line break-words">{m.text}</p>
                    </div>
                  </li>
                );
              })}
            </ol>
            {thread.screenshot && (
              <figure className="mt-4 space-y-1">
                {/* eslint-disable-next-line @next/next/no-img-element -- the person's screenshot, any size */}
                <img
                  src={thread.screenshot.url}
                  alt={`Screenshot ${thread.name} sent`}
                  className="max-h-96 w-auto rounded-xl border border-line"
                />
                <figcaption className="text-xs text-fg-subtle">{thread.screenshot.name || "Screenshot"}</figcaption>
              </figure>
            )}
          </Panel>

          <Panel
            label="Reply"
            title={`Reply to ${thread.name}`}
            description={`Emailed to ${thread.email} from Fowlex, and kept here.`}
          >
            <div className="space-y-3">
              <Field id="support-reply" label="Your reply" error={error("text")}>
                {(a11y) => <Textarea {...a11y} rows={6} value={reply} onChange={(e) => setReply(e.target.value)} />}
              </Field>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {done === "reply" && (
                  <p role="status" className="mr-auto text-sm text-success-fg">
                    Sent. It&apos;s in their email and their messages.
                  </p>
                )}
                {done === "resolve" && (
                  <p role="status" className="mr-auto text-sm text-success-fg">
                    Sent, and marked resolved.
                  </p>
                )}
                <Button
                  type="button"
                  variant="secondary"
                  loading={busy === "resolve"}
                  disabled={!reply.trim() || !!busy}
                  onClick={() => void answer(true)}
                >
                  Send and resolve
                </Button>
                <Button
                  type="button"
                  loading={busy === "reply"}
                  disabled={!reply.trim() || !!busy}
                  onClick={() => void answer(false)}
                >
                  <Send className="size-4" aria-hidden />
                  Send reply
                </Button>
              </div>
            </div>
          </Panel>
        </div>

        <div className="space-y-6">
          <Panel label="From" title="From">
            <dl className="space-y-3 text-sm">
              <Row label="Person">
                {thread.name}, {thread.role}
                <br />
                <a href={`mailto:${thread.email}`} className="text-brand-fg hover:underline">
                  {thread.email}
                </a>
              </Row>
              <Row label="Business">
                <Link
                  href={`/businesses/${thread.businessId}`}
                  className="inline-flex items-center gap-1 font-semibold text-brand-fg hover:underline"
                >
                  {thread.businessName || "Open the business"}
                  <ExternalLink className="size-3.5" aria-hidden />
                </Link>
              </Row>
              <Row label="Plan">{thread.plan || "None"}</Row>
              <Row label="Page">{thread.page ? <span className="font-mono">{thread.page}</span> : "Not known"}</Row>
              <Row label="Sent">{WHEN.format(new Date(thread.createdAt))}</Row>
              <Row label="App version">
                {thread.appVersion ? <span className="font-mono">{thread.appVersion}</span> : "Not known"}
              </Row>
              <Row label="Browser">
                <span className="break-words text-xs text-fg-muted">{thread.userAgent || "Not known"}</span>
              </Row>
            </dl>
          </Panel>

          <Panel label="Handling" title="Handling">
            <div className="space-y-4">
              <Field id="support-status" label="Status">
                {(a11y) => (
                  <Select
                    {...a11y}
                    value={thread.status}
                    onChange={(e) => void change("status", { status: e.target.value as SupportStatus })}
                  >
                    {SUPPORT_STATUSES.map((s) => (
                      <option key={s} value={s}>
                        {STATUS_LABELS[s]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-fg">{thread.assignee ? `On it: ${thread.assignee}` : "Nobody's on it yet"}</span>
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  loading={busy === "assign"}
                  onClick={() => void change("assign", { assign: thread.assignee ? null : "me" })}
                >
                  {thread.assignee ? "Let it go" : "Take it"}
                </Button>
              </div>
            </div>
          </Panel>

          <Panel label="Notes" title="Notes" description="Only Fowlex's staff see these.">
            <div className="space-y-3">
              {thread.notes.map((n, i) => (
                <div key={i} className="rounded-lg bg-surface-subtle px-3 py-2 text-sm">
                  <p className="text-xs font-semibold text-fg-subtle">
                    {n.byName} · {WHEN.format(new Date(n.at))}
                  </p>
                  <p className="whitespace-pre-line text-fg">{n.text}</p>
                </div>
              ))}
              <Field id="support-note" label="Add a note" error={error("note")}>
                {(a11y) => <Textarea {...a11y} rows={2} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
              <Button
                type="button"
                size="sm"
                variant="secondary"
                loading={busy === "note"}
                disabled={!note.trim()}
                onClick={() => void change("note", { note }, () => setNote(""))}
              >
                Add note
              </Button>
            </div>
          </Panel>
        </div>
      </div>
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="text-fg">{children}</dd>
    </div>
  );
}
