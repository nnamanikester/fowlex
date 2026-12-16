"use client";

import * as React from "react";
import { Megaphone, Sparkles } from "lucide-react";

import { Button } from "@/components/ui/button";
import { authRequest } from "@/lib/auth/client";
import type { Notice } from "@/lib/messages/service";

/**
 * Fowlex's messages to this business, at the top of the page (plan step 7.8): what's new, or a
 * notice, each until the person puts it away ("Got it"), once for every business they're in.
 * Calm: a card, never a pop-up; nothing at all when there's nothing to say.
 */
export function Notices() {
  const [notices, setNotices] = React.useState<Notice[]>([]);
  React.useEffect(() => {
    let live = true;
    authRequest<{ notices: Notice[] }>("/api/announcements", "GET")
      .then((r) => live && setNotices(r.notices))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, []);

  if (!notices.length) return null;
  const away = (id: string) => {
    setNotices((n) => n.filter((x) => x.id !== id));
    // Put away here at once; a visit from Fowlex's support, or no connection, just doesn't keep it.
    authRequest(`/api/announcements/${id}/dismiss`, "POST").catch(() => undefined);
  };
  return (
    <section aria-label="From Fowlex" className="mb-6 space-y-3">
      {notices.map((n) => {
        const Icon = n.kind === "news" ? Sparkles : Megaphone;
        return (
          <article
            key={n.id}
            aria-label={n.title}
            className="flex items-start gap-3 rounded-xl border border-brand-line bg-brand-subtle px-4 py-3.5"
          >
            <Icon className="mt-0.5 size-4 shrink-0 text-brand-fg" aria-hidden />
            <div className="min-w-0 flex-1 space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wide text-brand-fg">
                {n.kind === "news" ? "New in Fowlex" : "From Fowlex"}
              </p>
              <h2 className="font-semibold text-fg-heading">{n.title}</h2>
              <div className="space-y-2 text-sm text-fg">
                {n.body.split(/\n{2,}/).map((p, i) => (
                  <p key={i} className="whitespace-pre-line">
                    {p}
                  </p>
                ))}
              </div>
            </div>
            <Button variant="ghost" size="sm" onClick={() => away(n.id)}>
              Got it
            </Button>
          </article>
        );
      })}
    </section>
  );
}
