"use client";

import * as React from "react";
import { ChevronLeft, ChevronRight, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import type { MessageContent } from "@/lib/messages/content";
import { cn } from "@/lib/utils";

/**
 * What's new from Fowlex (7.11): the slides, one at a time, each a picture, a title and a line or
 * two. On a phone they swipe (the strip snaps to each slide); on a computer arrows sit either side
 * (and ← → work); the dots say where you are and take you to a slide. The last slide's button puts
 * it away; before that, Skip (beside the dots) and the × at the top put it away too, so a phone
 * always has a way out. The app shows it in a sheet once; the console's preview shows this same card, so what's
 * previewed is what people see.
 */
export function WhatsNewCard({
  message,
  onDone,
  className,
}: {
  message: Pick<MessageContent, "title" | "slides">;
  /** Put it away: the last slide's button, Skip, and the ×. */
  onDone?: () => void;
  className?: string;
}) {
  const slides = message.slides.length ? message.slides : [{ image: null, title: message.title, body: "" }];
  const [at, setAt] = React.useState(0);
  const strip = React.useRef<HTMLDivElement>(null);
  const last = at === slides.length - 1;

  const go = (i: number) => {
    const to = Math.max(0, Math.min(slides.length - 1, i));
    setAt(to);
    const el = strip.current;
    el?.scrollTo?.({ left: to * el.clientWidth, behavior: "smooth" });
  };

  return (
    <section
      aria-label={`What's new: ${message.title}`}
      aria-roledescription="carousel"
      className={cn("overflow-hidden rounded-2xl bg-surface-raised", className)}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight") go(at + 1);
        if (e.key === "ArrowLeft") go(at - 1);
      }}
    >
      <div className="flex items-center justify-between gap-3 pl-5 pr-2 pt-2">
        <p className="flex items-center gap-1.5 pt-2 text-xs font-semibold uppercase tracking-wide text-brand-fg">
          <Sparkles className="size-3.5" aria-hidden /> New in Fowlex
        </p>
        <button
          type="button"
          aria-label="Close"
          onClick={onDone}
          className="focus-ring grid size-11 place-items-center rounded-full text-fg-muted hover:bg-surface-subtle hover:text-fg"
        >
          <X className="size-5" aria-hidden />
        </button>
      </div>
      <div className="relative">
        <div
          ref={strip}
          className="flex snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          onScroll={(e) => {
            const el = e.currentTarget;
            if (!el.clientWidth) return;
            const i = Math.round(el.scrollLeft / el.clientWidth);
            if (i !== at && i >= 0 && i < slides.length) setAt(i);
          }}
        >
          {slides.map((s, i) => (
            <div
              key={i}
              role="group"
              aria-roledescription="slide"
              aria-label={`${i + 1} of ${slides.length}`}
              aria-hidden={i !== at}
              className="w-full shrink-0 snap-center px-5 pb-2 pt-3"
            >
              {s.image && (
                // eslint-disable-next-line @next/next/no-img-element -- Fowlex's own uploaded pictures, any size
                <img
                  src={s.image.url}
                  alt={s.image.alt || ""}
                  className="mb-4 aspect-[16/10] w-full rounded-xl border border-line object-cover"
                />
              )}
              <h3 className="text-lg font-bold leading-snug text-fg-heading">{s.title}</h3>
              {s.body && <p className="mt-1.5 whitespace-pre-line text-[15px] leading-6 text-fg-muted">{s.body}</p>}
            </div>
          ))}
        </div>
        {slides.length > 1 && (
          <>
            <button
              type="button"
              aria-label="Previous"
              disabled={at === 0}
              onClick={() => go(at - 1)}
              className="focus-ring absolute left-1 top-[38%] hidden size-9 place-items-center rounded-full border border-line bg-surface/90 text-fg shadow-button disabled:opacity-0 md:grid"
            >
              <ChevronLeft className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              aria-label="Next"
              disabled={last}
              onClick={() => go(at + 1)}
              className="focus-ring absolute right-1 top-[38%] hidden size-9 place-items-center rounded-full border border-line bg-surface/90 text-fg shadow-button disabled:opacity-0 md:grid"
            >
              <ChevronRight className="size-4" aria-hidden />
            </button>
          </>
        )}
      </div>
      <div className="flex items-center justify-between gap-3 px-5 pb-5 pt-3">
        <div className="flex items-center gap-3">
          {slides.length > 1 && (
            <div role="tablist" aria-label="Slides" className="flex items-center gap-1.5">
              {slides.map((_, i) => (
                <button
                  key={i}
                  type="button"
                  role="tab"
                  aria-selected={i === at}
                  aria-label={`Slide ${i + 1}`}
                  onClick={() => go(i)}
                  className={cn(
                    "focus-ring h-2 rounded-full transition-all",
                    i === at ? "w-5 bg-brand" : "w-2 bg-line-strong hover:bg-fg-subtle",
                  )}
                />
              ))}
            </div>
          )}
          {!last && (
            <button
              type="button"
              onClick={onDone}
              className="focus-ring -my-2 rounded-lg px-2 py-2 text-sm font-medium text-fg-muted hover:text-fg"
            >
              Skip
            </button>
          )}
        </div>
        {last ? (
          <Button size="sm" onClick={onDone}>
            Got it
          </Button>
        ) : (
          <Button size="sm" variant="secondary" onClick={() => go(at + 1)}>
            Next
          </Button>
        )}
      </div>
    </section>
  );
}
