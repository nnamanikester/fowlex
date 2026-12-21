import * as React from "react";
import Link from "next/link";
import { ChevronLeft, Inbox, Send } from "lucide-react";

import { MarkSeen, WriteBack } from "./write-back";
import { Badge } from "@/components/ui/badge";
import { ListPager } from "@/components/tables/list-params";
import { LinkButton } from "@/components/ui/button";
import { STATUS_LABELS, type SupportStatus } from "@/lib/help/support-topics";
import type { MyThreads } from "@/lib/help/support";
import { cn } from "@/lib/utils";

const WHEN = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
});
const TONE: Record<SupportStatus, "warning" | "success" | "neutral"> = {
  open: "warning",
  waiting: "success",
  resolved: "neutral",
};

/**
 * Help → Your messages: each conversation with Fowlex, newest first and a page at a time, as a thread (theirs on the
 * right, Fowlex's answers on the left), with where it stands.
 */
export function MyMessages({ threads }: { threads: MyThreads }) {
  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <MarkSeen unread={threads.unread} />
      <Link
        href="/help"
        className="focus-ring inline-flex items-center gap-1 rounded-md text-sm font-semibold text-brand-fg"
      >
        <ChevronLeft className="size-4" aria-hidden />
        Help
      </Link>
      <header className="ob-enter-rise flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1">
          <h1 className="text-[1.75rem] font-black leading-tight tracking-tight text-fg-heading">Your messages</h1>
          <p className="text-base text-fg-muted">What you asked Fowlex, and our answers.</p>
        </div>
        <LinkButton href="/help/contact" size="sm">
          <Send className="size-4" aria-hidden />
          New message
        </LinkButton>
      </header>

      {threads.total === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong px-6 py-12 text-center">
          <span className="mx-auto mb-3 grid size-10 place-items-center rounded-xl bg-brand-subtle text-brand-fg">
            <Inbox className="size-5" aria-hidden />
          </span>
          <p className="font-bold text-fg-heading">No messages yet</p>
          <p className="mx-auto mt-1 max-w-sm text-sm text-fg-muted">
            When you ask Fowlex something from Help, it shows here with our answer.
          </p>
        </div>
      ) : (
        <ul className="space-y-4">
          {threads.rows.map((t) => (
            <li key={t.id}>
              <section
                aria-label={`${t.topicLabel}, ${t.number}`}
                className="overflow-hidden rounded-xl border border-line bg-surface shadow-card"
              >
                <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                  <div className="min-w-0">
                    <p className="font-bold text-fg-heading">{t.topicLabel}</p>
                    <p className="font-mono text-xs text-fg-subtle">{t.number}</p>
                  </div>
                  <span className="flex items-center gap-2">
                    {t.unread > 0 && (
                      <Badge tone="brand">{t.unread === 1 ? "New reply" : `${t.unread} new replies`}</Badge>
                    )}
                    <Badge tone={TONE[t.status]} dot>
                      {STATUS_LABELS[t.status]}
                    </Badge>
                  </span>
                </header>
                <ol className="space-y-3 px-4 py-4">
                  {t.messages.map((m) => {
                    const mine = m.from === "person";
                    return (
                      <li key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                        <div
                          className={cn(
                            "max-w-[85%] rounded-2xl px-3.5 py-2.5 text-[15px] leading-6",
                            mine
                              ? "rounded-br-md bg-brand-subtle text-fg"
                              : "rounded-bl-md border border-line bg-surface-subtle text-fg",
                          )}
                        >
                          <p className="mb-0.5 text-xs font-semibold text-fg-subtle">
                            {mine ? "You" : `${m.byName}, Fowlex`} · {WHEN.format(new Date(m.at))}
                          </p>
                          <p className="whitespace-pre-line break-words">{m.text}</p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
                <WriteBack id={t.id} resolved={t.status === "resolved"} />
              </section>
            </li>
          ))}
        </ul>
      )}
      <ListPager page={threads.page} size={threads.size} total={threads.total} />
    </div>
  );
}

/** "Still stuck?": under the help centre's answers and each guide, the way to ask a person. */
export function StillStuck({ from }: { from?: string }) {
  const href = from ? `/help/contact?from=${encodeURIComponent(from)}` : "/help/contact";
  return (
    <section
      aria-label="Still stuck?"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle/70 px-4 py-4"
    >
      <div className="space-y-0.5">
        <p className="font-bold text-fg-heading">Still stuck?</p>
        <p className="text-sm text-fg-muted">Ask a person at Fowlex. We answer by email, usually within a day.</p>
      </div>
      <LinkButton href={href} size="sm" variant="secondary">
        <Send className="size-4" aria-hidden />
        Contact us
      </LinkButton>
    </section>
  );
}
