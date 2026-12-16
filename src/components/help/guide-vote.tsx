"use client";

import * as React from "react";
import { ThumbsDown, ThumbsUp } from "lucide-react";

import { DrawnTick } from "@/components/onboarding/motion";
import { apiRequest } from "@/lib/auth/client";
import { cn } from "@/lib/utils";

/**
 * "Was this helpful? Yes / No" under a guide: one answer per person (tapping the other changes
 * it). The answer shows at once and is sent behind it; if it doesn't go through, it quietly goes
 * back to what it was.
 */
export function GuideVote({ slug, initial }: { slug: string; initial: boolean | null }) {
  const [vote, setVote] = React.useState<boolean | null>(initial);
  const [sending, setSending] = React.useState(false);

  const answer = async (helpful: boolean) => {
    if (sending || vote === helpful) return;
    const before = vote;
    setVote(helpful);
    setSending(true);
    try {
      await apiRequest(`/api/help/guides/${encodeURIComponent(slug)}/vote`, "POST", { helpful });
    } catch {
      setVote(before);
    } finally {
      setSending(false);
    }
  };

  return (
    <section
      aria-label="Was this helpful?"
      className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface px-4 py-3 shadow-card"
    >
      <p className="flex items-center gap-2 text-sm font-semibold text-fg-heading" aria-live="polite">
        {vote === null ? (
          "Was this helpful?"
        ) : (
          <>
            <DrawnTick className="size-4 text-success" />
            {vote ? "Thanks, glad it helped." : "Thanks. We'll make it clearer."}
          </>
        )}
      </p>
      <div className="flex gap-2">
        {([true, false] as const).map((helpful) => {
          const Icon = helpful ? ThumbsUp : ThumbsDown;
          const chosen = vote === helpful;
          return (
            <button
              key={String(helpful)}
              type="button"
              aria-pressed={chosen}
              onClick={() => void answer(helpful)}
              className={cn(
                "focus-ring ob-press inline-flex h-10 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition-colors",
                chosen
                  ? "border-brand bg-brand-subtle text-brand-fg"
                  : "border-line-strong bg-surface text-fg hover:bg-surface-subtle",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {helpful ? "Yes" : "No"}
            </button>
          );
        })}
      </div>
    </section>
  );
}
