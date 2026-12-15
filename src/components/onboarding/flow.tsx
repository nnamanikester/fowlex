"use client";

import * as React from "react";
import Image from "next/image";
import {
  ArrowLeft,
  Building2,
  Check,
  CircleAlert,
  Landmark,
  UserRound,
  Users,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { Question } from "@/components/simple-flow";
import { Button } from "@/components/ui/button";
import { progressOf, SECTIONS, type Section } from "@/lib/onboarding/rules";
import { cn } from "@/lib/utils";

/**
 * The frame of sign-up and setup (phase 6): one question a screen, a back arrow and honest
 * progress at the top, and one button at the bottom in the thumb's reach. Phone first; on a wide
 * screen it's the same column, centred on the canvas.
 */

export const SECTION_ICONS: Record<Section, LucideIcon> = {
  You: UserRound,
  "Your business": Building2,
  "Your farm": Warehouse,
  "Getting paid": Landmark,
  "Your team": Users,
};

/** The section's icon in its soft tinted circle: the same on every screen of a section. */
export function SectionIcon({ section, icon }: { section?: Section; icon?: LucideIcon }) {
  const Icon = icon ?? SECTION_ICONS[section ?? "You"];
  return (
    <span aria-hidden className="mb-3 grid size-12 place-items-center rounded-2xl bg-brand-subtle text-brand-fg">
      <Icon className="size-6" strokeWidth={1.75} />
    </span>
  );
}

/**
 * Where someone is: one bar per section, the one they're in filling as they go. It counts
 * sections, not screens, so answers that add or skip screens never make it lie.
 */
export function Progress({ screen, order }: { screen: string; order: readonly string[] }) {
  const { section, index, share } = progressOf(screen, order);
  const filled = share * SECTIONS.length;
  return (
    <div className="space-y-2">
      <div
        role="progressbar"
        aria-label="Setting up"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(share * 100)}
        aria-valuetext={`${section}: part ${index + 1} of ${SECTIONS.length}`}
        className="flex gap-1.5"
      >
        {SECTIONS.map((s, i) => (
          <span key={s} className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-muted">
            <span
              className="block h-full rounded-full bg-brand transition-[width] duration-300 ease-out"
              style={{ width: `${Math.round(Math.min(1, Math.max(0, filled - i)) * 100)}%` }}
            />
          </span>
        ))}
      </div>
      <p className="flex items-center justify-between text-[13px] font-semibold text-fg-muted" aria-live="polite">
        <span>{section}</span>
        <span className="font-medium text-fg-subtle">
          {index + 1} of {SECTIONS.length}
        </span>
      </p>
    </div>
  );
}

/** The page around every screen: the top bar (back, the mark, progress) and the column. */
export function OnboardingShell({
  children,
  progress,
  onBack,
  aside,
}: {
  children: React.ReactNode;
  progress?: React.ReactNode;
  onBack?: (() => void) | null;
  /** Something quiet at the top right ("Sign out"). */
  aside?: React.ReactNode;
}) {
  return (
    <div className="min-h-dvh bg-canvas sm:px-6 sm:py-10">
      <div className="mx-auto flex min-h-dvh w-full max-w-[30rem] flex-col bg-surface sm:min-h-[min(52rem,calc(100dvh-5rem))] sm:rounded-2xl sm:border sm:border-line sm:shadow-card">
        <header className="sticky top-0 z-10 space-y-3 bg-surface/95 px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] backdrop-blur sm:rounded-t-2xl sm:px-6 sm:pt-5">
          <div className="grid h-11 grid-cols-[2.75rem_1fr_auto] items-center gap-2">
            {onBack ? (
              <button
                type="button"
                onClick={onBack}
                aria-label="Back"
                className="focus-ring -ml-1.5 grid size-11 place-items-center rounded-xl text-fg-muted transition-colors hover:bg-surface-subtle hover:text-fg"
              >
                <ArrowLeft className="size-5" />
              </button>
            ) : (
              <span />
            )}
            <span className="flex justify-center">
              <Image src="/brand/fowlex-icon-color.svg" alt="Fowlex" width={28} height={28} className="dark:hidden" />
              <Image
                src="/brand/fowlex-icon-reverse.svg"
                alt="Fowlex"
                width={28}
                height={28}
                className="hidden dark:block"
              />
            </span>
            <span className="flex min-w-11 justify-end">{aside}</span>
          </div>
          {progress}
        </header>
        {children}
      </div>
    </div>
  );
}

export type Action = {
  label: string;
  /** While it works: the button keeps its size and shows a spinner. */
  loading?: boolean;
  disabled?: boolean;
};

/**
 * One screen: the question (focused when it arrives, so a screen reader starts there), what to
 * answer, and the bar at the bottom with the one main button (Enter does the same) and, on a screen
 * that can wait, "Skip for now" beside it.
 */
export function Screen({
  id,
  title,
  hint,
  section,
  icon,
  children,
  primary,
  onSubmit,
  skip,
  error,
  below,
  focus,
}: {
  /** The field to put the cursor in when the screen arrives (a screen to type on); else the question. */
  focus?: React.RefObject<HTMLElement | null>;
  /** Which screen: focus moves to its heading whenever it changes. */
  id: string;
  title: string;
  hint?: React.ReactNode;
  section?: Section;
  icon?: LucideIcon | null;
  children?: React.ReactNode;
  primary: Action;
  onSubmit: () => void;
  skip?: { label?: string; onSkip: () => void } | null;
  /** What went wrong with the whole screen (a field's own error goes under it). */
  error?: React.ReactNode;
  /** Something quiet under the main button ("Already have an account? Sign in"). */
  below?: React.ReactNode;
}) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => {
    (focus?.current ?? heading.current)?.focus({ preventScroll: true });
    document.scrollingElement?.scrollTo?.({ top: 0 });
    // Only when the screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!primary.loading && !primary.disabled) onSubmit();
      }}
      className="flex flex-1 flex-col"
    >
      <main key={id} className="flex-1 animate-slide-up px-5 pb-8 pt-5 sm:px-8 sm:pt-7">
        <Question
          as="h1"
          title={title}
          hint={hint}
          headingRef={heading}
          icon={icon === null ? null : <SectionIcon section={section} icon={icon} />}
        >
          {children}
        </Question>
      </main>
      <div className="sticky bottom-0 z-10 space-y-3 border-t border-line bg-surface/95 px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 backdrop-blur sm:rounded-b-2xl sm:px-8 sm:pb-6">
        {error && (
          <p role="alert" className="flex items-start gap-2 text-sm font-medium text-danger-fg">
            <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
            <span>{error}</span>
          </p>
        )}
        <div className={cn("flex items-center gap-3", skip && "flex-row-reverse")}>
          <Button
            type="submit"
            size="lg"
            fullWidth
            loading={primary.loading}
            disabled={primary.disabled}
            className={cn("min-h-14 text-[17px]", skip && "flex-1")}
          >
            {primary.label}
          </Button>
          {skip && (
            <Button
              type="button"
              variant="ghost"
              size="lg"
              onClick={skip.onSkip}
              disabled={primary.loading}
              className="min-h-14 shrink-0 px-4 text-[15px]"
            >
              {skip.label ?? "Skip for now"}
            </Button>
          )}
        </div>
        {below && <div className="text-center text-sm text-fg-muted">{below}</div>}
      </div>
    </form>
  );
}

/**
 * A list to tick, ticked for you: one row each, the whole row the target, "Tick all" when some are
 * off. For longer lists than big answer cards suit (stock items, categories).
 */
export function TickList({
  label,
  items,
  ticked,
  onChange,
}: {
  label: string;
  items: { key: string; title: string; detail?: string; locked?: string }[];
  ticked: string[];
  onChange: (next: string[]) => void;
}) {
  const open = items.filter((i) => !i.locked);
  const all = open.every((i) => ticked.includes(i.key));
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between text-sm">
        <span className="font-semibold text-fg-muted">
          {ticked.length} of {items.length} ticked
        </span>
        <button
          type="button"
          onClick={() => onChange(all ? items.filter((i) => i.locked).map((i) => i.key) : items.map((i) => i.key))}
          className="focus-ring min-h-11 rounded-lg px-1 font-semibold text-brand-fg"
        >
          {all ? "Untick all" : "Tick all"}
        </button>
      </div>
      <ul
        role="group"
        aria-label={label}
        className="divide-y divide-line overflow-hidden rounded-2xl border border-line"
      >
        {items.map((item) => {
          const on = ticked.includes(item.key);
          return (
            <li key={item.key}>
              <label
                className={cn(
                  "flex min-h-14 cursor-pointer items-center gap-3.5 px-4 py-3 transition-colors has-[:focus-visible]:bg-brand-subtle",
                  on ? "bg-surface" : "bg-surface-subtle/60",
                  item.locked && "cursor-default",
                )}
              >
                <input
                  type="checkbox"
                  checked={on}
                  disabled={!!item.locked}
                  onChange={() =>
                    onChange(
                      on
                        ? ticked.filter((k) => k !== item.key)
                        : items.map((i) => i.key).filter((k) => k === item.key || ticked.includes(k)),
                    )
                  }
                  className="peer sr-only"
                />
                <span
                  aria-hidden
                  className={cn(
                    "grid size-6 shrink-0 place-items-center rounded-md border-2 transition-colors",
                    on ? "border-brand bg-brand text-white dark:text-charcoal" : "border-line-strong bg-surface",
                  )}
                >
                  {on && <Check className="size-4" strokeWidth={3} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-[16px] font-semibold", on ? "text-fg" : "text-fg-muted")}>
                    {item.title}
                  </span>
                  {(item.locked || item.detail) && (
                    <span className="block text-[13px] text-fg-subtle">{item.locked ?? item.detail}</span>
                  )}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** A big field for a screen's one answer: the label always shown, 18px text (no zoom on phones). */
export const bigInput = "min-h-14 rounded-xl px-4 text-[18px] sm:text-[18px]";
