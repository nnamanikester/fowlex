"use client";

import * as React from "react";
import { Megaphone, Sparkles } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Panel } from "@/components/kit/panel";
import { TableSkeleton } from "@/components/kit/skeletons";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import type { AnnouncementView } from "@/lib/messages/service";
import { counted } from "@/lib/words";

type Plan = { key: string; name: string };
type Found = { id: string; name: string };
const STATE: Record<AnnouncementView["state"], { label: string; tone: BadgeTone }> = {
  showing: { label: "Showing", tone: "success" },
  scheduled: { label: "Scheduled", tone: "info" },
  ended: { label: "Ended", tone: "neutral" },
};
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
  });

/**
 * Messages to businesses (plan step 7.8): write what's new or a notice for every business, a plan
 * or one business, from now or later, until a time or until taken down, and email it to the
 * owners if it should; then each one's reach: showing, emailed to, put away by.
 */
export function MessagesBoard() {
  const [data, setData] = React.useState<{ announcements: AnnouncementView[]; plans: Plan[] } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [turn, setTurn] = React.useState(0);
  const [ending, setEnding] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<{ announcements: AnnouncementView[]; plans: Plan[] }>("/api/announcements", "GET")
      .then((d) => live && setData(d))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [turn]);
  const reload = () => setTurn((t) => t + 1);

  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <TableSkeleton rows={5} columns={3} />;
  const end = async (a: AnnouncementView) => {
    setEnding(a.id);
    try {
      await authRequest(`/api/announcements/${a.id}`, "PATCH", { end: true });
      done("Taken down");
    } finally {
      setEnding(null);
      reload();
    }
  };
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_420px]">
      <Panel
        label="Messages"
        title="Messages"
        description="Newest first. Each shows at the top of the app until the person puts it away."
        flush
      >
        {data.announcements.length ? (
          <ul className="divide-y divide-line">
            {data.announcements.map((a) => {
              const Icon = a.kind === "news" ? Sparkles : Megaphone;
              return (
                <li key={a.id} className="flex items-start gap-3 px-5 py-4 text-sm">
                  <Icon className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-fg">{a.title}</span>
                      <Badge tone={STATE[a.state].tone}>{STATE[a.state].label}</Badge>
                    </p>
                    <p className="line-clamp-2 whitespace-pre-line text-fg-muted">{a.body}</p>
                    <p className="text-xs text-fg-muted">
                      {a.audience.label} · {a.kind === "news" ? "What's new" : "Notice"} · from {when(a.startsAt)}
                      {a.endsAt ? ` to ${when(a.endsAt)}` : ""} · by {a.byName || "Fowlex"}
                    </p>
                    <p className="text-xs text-fg-muted">
                      {a.emailOwners ? `Emailed to ${counted(a.emailedTo, "owner")} · ` : ""}
                      Put away by {counted(a.dismissals, "person", "people")}
                    </p>
                  </div>
                  {a.state !== "ended" && (
                    <Button
                      variant="ghost"
                      size="sm"
                      loading={ending === a.id}
                      onClick={() => end(a)}
                      aria-label={`Take down ${a.title}`}
                    >
                      Take down
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <EmptyState
            icon={<Megaphone />}
            title="No messages yet"
            description="What's new and notices written here show at the top of the app for the businesses they're for."
          />
        )}
      </Panel>
      <Composer plans={data.plans} onSent={reload} />
    </div>
  );
}

function Composer({ plans, onSent }: { plans: Plan[]; onSent: () => void }) {
  const [kind, setKind] = React.useState<"news" | "notice">("news");
  const [title, setTitle] = React.useState("");
  const [body, setBody] = React.useState("");
  const [audience, setAudience] = React.useState<"everyone" | "plan" | "business">("everyone");
  const [planKey, setPlanKey] = React.useState("");
  const [q, setQ] = React.useState("");
  const [found, setFound] = React.useState<Found[]>([]);
  const [business, setBusiness] = React.useState<Found | null>(null);
  const [startsAt, setStartsAt] = React.useState("");
  const [endsAt, setEndsAt] = React.useState("");
  const [email, setEmail] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);

  React.useEffect(() => {
    if (audience !== "business" || !q.trim()) return;
    let live = true;
    const timer = setTimeout(() => {
      authRequest<{ businesses: Found[] }>(`/api/businesses?q=${encodeURIComponent(q.trim())}`, "GET")
        .then((r) => live && setFound(r.businesses.slice(0, 6).map((b) => ({ id: b.id, name: b.name }))))
        .catch(() => live && setFound([]));
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [q, audience]);

  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const iso = (local: string) => (local ? new Date(local).toISOString() : "");
  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/announcements", "POST", {
        kind,
        title,
        body,
        audience: { kind: audience, planKey, businessId: business?.id ?? "" },
        startsAt: iso(startsAt),
        endsAt: iso(endsAt),
        emailOwners: email,
      });
      done(email ? "Sent, and emailed to the owners" : "Sent");
      setTitle("");
      setBody("");
      setStartsAt("");
      setEndsAt("");
      setEmail(false);
      // Ready for the next one, where it starts.
      document.getElementById("message-title")?.focus();
      onSent();
    } catch (err) {
      setProblem(asProblem(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel
      label="Write a message"
      title="Write a message"
      description="Plain and calm: what it is, and what to do, if anything."
    >
      <form noValidate className="space-y-4" onSubmit={send}>
        {problem && !problem.field && <FormAlert title={problem.message} />}
        <Segmented
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "news", label: "What's new" },
            { value: "notice", label: "Notice" },
          ]}
        />
        <Field id="message-title" label="Title" error={error("title")}>
          {(a11y) => <Input {...a11y} maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />}
        </Field>
        <Field id="message-body" label="Message" hint="A blank line starts a new paragraph." error={error("body")}>
          {(a11y) => (
            <Textarea {...a11y} rows={5} maxLength={2000} value={body} onChange={(e) => setBody(e.target.value)} />
          )}
        </Field>
        <Field id="message-audience" label="For" error={error("audience")}>
          {(a11y) => (
            <Select {...a11y} value={audience} onChange={(e) => setAudience(e.target.value as typeof audience)}>
              <option value="everyone">Every business</option>
              <option value="plan">Businesses on a plan</option>
              <option value="business">One business</option>
            </Select>
          )}
        </Field>
        {audience === "plan" && (
          <Field id="message-plan" label="Plan" error={error("planKey")}>
            {(a11y) => (
              <Select {...a11y} value={planKey} onChange={(e) => setPlanKey(e.target.value)}>
                <option value="">Choose a plan</option>
                {plans.map((p) => (
                  <option key={p.key} value={p.key}>
                    {p.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        )}
        {audience === "business" && (
          <div className="space-y-2">
            <Field
              id="message-business"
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
            {!business && q.trim() && found.length > 0 && (
              <ul aria-label="Businesses found" className="flex flex-wrap gap-2">
                {found.map((f) => (
                  <li key={f.id}>
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        setBusiness(f);
                        // The button goes once chosen: keep the place on the field, not lost to the page.
                        document.getElementById("message-business")?.focus();
                      }}
                    >
                      {f.name}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="message-starts" label="From (optional)" hint="Lagos time. Empty: now." error={error("startsAt")}>
            {(a11y) => (
              <Input {...a11y} type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            )}
          </Field>
          <Field id="message-ends" label="Until (optional)" hint="Empty: until taken down." error={error("endsAt")}>
            {(a11y) => (
              <Input {...a11y} type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            )}
          </Field>
        </div>
        <label className="flex items-start justify-between gap-3 text-sm">
          <span>
            <span className="block font-semibold text-fg">Email it to the owners too</span>
            <span className="block text-fg-muted">Once, now, from Fowlex.</span>
          </span>
          <ToggleSwitch checked={email} onChange={setEmail} ariaLabel="Email it to the owners too" />
        </label>
        <Button type="submit" loading={busy} className="w-full">
          Send
        </Button>
      </form>
    </Panel>
  );
}
