"use client";

import * as React from "react";
import { Mail, Monitor, Smartphone } from "lucide-react";

import { NoticeBanner } from "@/components/messages/notice-banner";
import { WhatsNewCard } from "@/components/messages/whats-new";
import { renderEmail } from "@/lib/emails/layout";
import type { MessageContent } from "@/lib/messages/content";
import { emailOf } from "@/lib/messages/email";
import { cn } from "@/lib/utils";

const VIEWS = [
  { id: "phone", label: "Phone", icon: Smartphone },
  { id: "desktop", label: "Computer", icon: Monitor },
  { id: "email", label: "Email", icon: Mail },
] as const;

/**
 * The message as people will see it, with the app's own components (the What's new card, the
 * notice banner) and the email's own layout: on a phone (390 wide), on a computer, and as the email.
 * Nothing here is drawn twice, so the preview can't drift from what's sent.
 */
export function MessagePreview({ message, email }: { message: MessageContent; email: boolean }) {
  const [view, setView] = React.useState<(typeof VIEWS)[number]["id"]>("phone");
  const html = React.useMemo(() => {
    if (view !== "email") return "";
    const origin = typeof window === "undefined" ? "" : window.location.origin;
    return renderEmail(emailOf(message, "Ada Obi", origin), { name: "Fowlex", logoUrl: null, origin }).html;
  }, [view, message]);

  return (
    <section aria-label="Preview" className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-fg-heading">Preview</h2>
        <div
          role="tablist"
          aria-label="Preview on"
          className="inline-flex rounded-lg bg-surface-muted p-0.5 text-xs font-semibold"
        >
          {VIEWS.map((v) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={view === v.id}
              onClick={() => setView(v.id)}
              className={cn(
                "focus-ring inline-flex items-center gap-1 rounded-md px-2.5 py-1",
                view === v.id ? "bg-surface text-fg shadow-button" : "text-fg-muted hover:text-fg",
              )}
            >
              <v.icon className="size-3.5" aria-hidden /> {v.label}
            </button>
          ))}
        </div>
      </div>

      {view === "email" ? (
        <div className="overflow-hidden rounded-2xl border border-line bg-[#FBF6EE]">
          {!email && (
            <p className="border-b border-line bg-surface px-3 py-2 text-xs text-fg-muted">
              Not emailed: turn on Email under Schedule to send it.
            </p>
          )}
          <iframe title="The email" srcDoc={html} sandbox="" className="h-[36rem] w-full" />
        </div>
      ) : (
        <div
          data-preview={view}
          className={cn(
            "mx-auto overflow-hidden border border-line bg-canvas shadow-card",
            view === "phone" ? "w-[390px] max-w-full rounded-[2rem] p-3" : "w-full rounded-xl p-5",
          )}
        >
          {/* The page behind it, quietened: what it sits on in the app. */}
          <div className={cn("space-y-3", view === "desktop" && "mx-auto max-w-3xl")}>
            {message.kind === "notice" ? (
              <>
                <NoticeBanner message={message} />
                <div aria-hidden className="space-y-2 opacity-40">
                  <div className="h-6 w-40 rounded bg-surface-muted" />
                  <div className="h-24 rounded-xl bg-surface-muted" />
                </div>
              </>
            ) : (
              <div
                className={cn("rounded-2xl border border-line shadow-pop", view === "desktop" && "mx-auto max-w-lg")}
              >
                <WhatsNewCard message={message} />
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
