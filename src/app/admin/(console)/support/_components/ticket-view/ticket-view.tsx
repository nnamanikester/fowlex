"use client";

import * as React from "react";
import { CheckCircle2, Lock, MessageSquareText, Send, X } from "lucide-react";

import { ChoiceMenu, PriorityDot, SlaChip, STATUS, when } from "../words";
import { FormAlert } from "@/components/auth";
import { done } from "@/components/kit/notify";
import { DetailSkeleton } from "@/components/kit/skeletons";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Menu, MenuItem } from "@/components/ui/menu";
import { type AuthError, asProblem, authRequest } from "@/lib/auth/client";
import { SUPPORT_PRIORITIES, PRIORITY_LABELS } from "@/lib/help/support-topics";
import { cn } from "@/lib/utils";

import { Context } from "./context";
import { Tags } from "./tags";
import { type Macro, type Ticket, type TicketCommands } from "./types";

/**
 * One message, Front-like: who's on it, its status, priority, tags and timer up top; the person's
 * messages, Fowlex's replies and the team's notes on one timeline (notes in amber, marked only the
 * team sees them); a composer that's either a reply (emailed and shown in their app) or a note,
 * never mistaken one for the other; and the business beside it.
 */
export function TicketView({
  id,
  macros,
  commandsRef,
  onChanged,
  onClose,
}: {
  id: string;
  macros: Macro[];
  commandsRef: React.RefObject<TicketCommands | null>;
  onChanged: () => void;
  onClose?: () => void;
}) {
  const [loaded, setLoaded] = React.useState<{ id: string; t: Ticket } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [mode, setMode] = React.useState<"reply" | "note">("reply");
  const [text, setText] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<string | null>(null);
  const box = React.useRef<HTMLTextAreaElement>(null);
  const end = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    let live = true;
    authRequest<{ request: Ticket }>(`/api/support/${id}`, "GET")
      .then((r) => {
        if (!live) return;
        setLoaded({ id, t: r.request });
        setFailure(null);
      })
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, [id]);
  // A new message starts with a clean composer.
  const [wasId, setWasId] = React.useState(id);
  if (wasId !== id) {
    setWasId(id);
    setText("");
    setMode("reply");
    setProblem(null);
  }
  const t = loaded?.id === id ? loaded.t : null;
  React.useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [t?.events.length]);

  const change = React.useCallback(
    async (body: Record<string, unknown>, message: string) => {
      setBusy(Object.keys(body).join(","));
      setProblem(null);
      try {
        const r = await authRequest<{ request: Ticket }>(`/api/support/${id}`, "PATCH", body);
        setLoaded({ id, t: r.request });
        done(message);
        onChanged();
      } catch (e) {
        setProblem(asProblem(e).message);
      } finally {
        setBusy(null);
      }
    },
    [id, onChanged],
  );

  const me = t?.team.find((m) => m.isYou) ?? null;
  React.useEffect(() => {
    commandsRef.current = {
      reply: () => {
        setMode("reply");
        requestAnimationFrame(() => box.current?.focus());
      },
      note: () => {
        setMode("note");
        requestAnimationFrame(() => box.current?.focus());
      },
      resolve: () => void change({ status: "resolved" }, "Resolved"),
      assignMe: () => void change({ assign: "me" }, "It's yours"),
    };
    return () => {
      commandsRef.current = null;
    };
  }, [commandsRef, change]);

  const send = async (resolve = false) => {
    const words = text.trim();
    if (!words) return;
    setBusy(resolve ? "resolve" : mode);
    setProblem(null);
    try {
      const r =
        mode === "reply"
          ? await authRequest<{ request: Ticket }>(`/api/support/${id}/reply`, "POST", { text: words, resolve })
          : await authRequest<{ request: Ticket }>(`/api/support/${id}`, "PATCH", { note: words });
      setLoaded({ id, t: r.request });
      setText("");
      done(
        mode === "note" ? "Note added" : resolve ? "Replied and resolved" : `Sent to ${r.request.name.split(" ")[0]}`,
      );
      onChanged();
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(null);
    }
  };

  const insertSaved = async (m: Macro) => {
    try {
      const r = await authRequest<{ text: string }>(`/api/support/macros/${m.id}`, "POST", { ticketId: id });
      setMode("reply");
      setText((before) => (before.trim() ? `${before.trimEnd()}\n\n${r.text}` : r.text));
      requestAnimationFrame(() => box.current?.focus());
    } catch (e) {
      setProblem(asProblem(e).message);
    }
  };

  if (failure) return <FormAlert title={failure.message} />;
  if (!t) return <DetailSkeleton />;
  const first = t.name.split(" ")[0] || "them";

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <section aria-label={`${t.number}, ${t.topic}`} className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="space-y-3 border-b border-line px-4 py-3 md:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex flex-wrap items-center gap-2 text-xs text-fg-muted">
                <span className="font-mono">{t.number}</span>
                <Badge tone={STATUS[t.status].tone}>{STATUS[t.status].label}</Badge>
                <SlaChip sla={t.sla} />
              </p>
              <h2 className="mt-1 text-lg font-bold leading-snug text-fg-heading [overflow-wrap:anywhere]">
                {t.topic}
              </h2>
              <p className="text-sm text-fg-muted [overflow-wrap:anywhere]">
                {t.name} · {t.businessName}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              {t.status !== "resolved" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === "status"}
                  onClick={() => void change({ status: "resolved" }, "Resolved")}
                >
                  <CheckCircle2 aria-hidden /> Resolve
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={busy === "status"}
                  onClick={() => void change({ status: "open" }, "Opened again")}
                >
                  Open again
                </Button>
              )}
              {onClose && (
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Close the message"
                  className="focus-ring grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface-subtle"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ChoiceMenu
              label="On it"
              value={t.assigneeId ?? ""}
              options={[
                { value: "", label: "Nobody" },
                ...t.team.map((m) => ({ value: m.id, label: m.isYou ? `${m.name} (you)` : m.name })),
              ]}
              onChange={(v) =>
                void change(
                  { assign: v ? (v === me?.id ? "me" : v) : null },
                  v ? `On ${t.team.find((m) => m.id === v)?.name ?? "it"}` : "Nobody's on it now",
                )
              }
            />
            <ChoiceMenu
              label="Priority"
              value={t.priority}
              options={SUPPORT_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABELS[p] }))}
              render={(p) => <PriorityDot priority={p} />}
              onChange={(p) => void change({ priority: p }, `Priority: ${PRIORITY_LABELS[p].toLowerCase()}`)}
            />
            <Tags tags={t.tags} onChange={(tags) => void change({ tags }, "Tags saved")} />
          </div>
          {problem && <FormAlert title={problem} />}
        </header>
        <Context t={t} />

        <ol aria-label="Conversation" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 md:px-5">
          {t.events.map((e) =>
            e.kind === "note" ? (
              <li key={e.id} aria-label="Internal note">
                <div className="rounded-xl border border-warning/30 bg-warning-subtle px-3.5 py-2.5 text-sm">
                  <p className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-warning-fg">
                    <Lock className="size-3" aria-hidden /> Internal note · {e.byName} · {when(e.at)}
                  </p>
                  <p className="whitespace-pre-line break-words text-fg">{e.text}</p>
                </div>
              </li>
            ) : (
              <li key={e.id} className={cn("flex", e.from === "staff" ? "justify-end" : "justify-start")}>
                <div
                  className={cn(
                    "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-6",
                    e.from === "staff"
                      ? "rounded-br-md bg-brand-subtle text-fg"
                      : "rounded-bl-md border border-line bg-surface text-fg",
                  )}
                >
                  <p className="mb-0.5 text-xs font-semibold text-fg-subtle">
                    {e.from === "staff" ? `${e.byName}, Fowlex` : e.byName} · {when(e.at)}
                  </p>
                  <p className="whitespace-pre-line break-words">{e.text}</p>
                </div>
              </li>
            ),
          )}
          <div ref={end} />
        </ol>

        <form
          aria-label={mode === "note" ? "Internal note" : `Reply to ${first}`}
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
          className={cn(
            "border-t px-4 py-3 md:px-5",
            mode === "note" ? "border-warning/40 bg-warning-subtle/60" : "border-line bg-surface",
          )}
        >
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <div
              role="tablist"
              aria-label="Write"
              className="inline-flex rounded-lg bg-surface-muted p-0.5 text-xs font-semibold"
            >
              {(["reply", "note"] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  role="tab"
                  aria-selected={mode === m}
                  onClick={() => setMode(m)}
                  className={cn(
                    "focus-ring inline-flex items-center gap-1 rounded-md px-2.5 py-1",
                    mode === m ? "bg-surface text-fg shadow-button" : "text-fg-muted hover:text-fg",
                  )}
                >
                  {m === "reply" ? (
                    <>
                      <Send className="size-3" aria-hidden /> Reply
                    </>
                  ) : (
                    <>
                      <Lock className="size-3" aria-hidden /> Internal note
                    </>
                  )}
                </button>
              ))}
            </div>
            {mode === "reply" && macros.length > 0 && (
              <Menu
                label="Saved replies"
                align="end"
                side="top"
                className="max-h-72 w-72 overflow-y-auto"
                trigger={({ ref, ...props }) => (
                  <button
                    ref={ref}
                    type="button"
                    {...props}
                    className="focus-ring inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-brand-fg hover:bg-brand-subtle"
                  >
                    <MessageSquareText className="size-3.5" aria-hidden /> Saved replies
                  </button>
                )}
              >
                {macros.map((m) => (
                  <MenuItem key={m.id} onSelect={() => void insertSaved(m)} hint={m.body.slice(0, 60)}>
                    {m.title}
                  </MenuItem>
                ))}
              </Menu>
            )}
          </div>
          <label htmlFor={`compose-${id}`} className="sr-only">
            {mode === "note" ? "Internal note" : `Reply to ${first}`}
          </label>
          <textarea
            id={`compose-${id}`}
            ref={box}
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                e.preventDefault();
                void send();
              }
              if (e.key === "Escape") box.current?.blur();
            }}
            placeholder={
              mode === "note"
                ? "Only Fowlex's team sees this."
                : `Write to ${first}. They get it by email and in the app.`
            }
            className={cn(
              "focus-ring w-full resize-y rounded-xl border px-3 py-2 text-sm text-fg placeholder:text-fg-subtle",
              mode === "note" ? "border-warning/40 bg-surface" : "border-line bg-surface",
            )}
          />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-fg-muted">
              {mode === "note" ? (
                <>
                  <Lock className="mr-1 inline size-3" aria-hidden />
                  Never sent to {first}.
                </>
              ) : (
                <>Emailed to {t.email} and shown in their app. ⌘↵ sends.</>
              )}
            </p>
            <div className="flex gap-2">
              {mode === "reply" && t.status !== "resolved" && (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={!text.trim()}
                  loading={busy === "resolve"}
                  onClick={() => void send(true)}
                >
                  Send and resolve
                </Button>
              )}
              <Button type="submit" size="sm" disabled={!text.trim()} loading={busy === mode}>
                {mode === "note" ? "Add note" : "Send reply"}
              </Button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}
