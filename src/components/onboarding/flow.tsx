"use client";

import * as React from "react";
import Image from "next/image";
import {
  ArrowLeft,
  Check,
  CircleAlert,
  Store,
  UserRound,
  Users,
  Wallet,
  Warehouse,
  type LucideIcon,
} from "lucide-react";

import { DirectionContext, DrawnTick, useDirection } from "./motion";
import { Question } from "@/components/simple-flow";
import { Button } from "@/components/ui/button";
import { progressOf, SECTION_OF, SECTIONS, type Section } from "@/lib/onboarding/rules";
import { enterClass } from "@/lib/onboarding/motion";
import { cn } from "@/lib/utils";

/**
 * The frame of sign-up and setup (phase 6): one question a screen, a back arrow and honest
 * progress at the top, and one button at the bottom in the thumb's reach. Phone first: one column.
 * From 1024px, the brand panel on the left walks the five sections, and the question sits on the right.
 */

/** One icon per section, the same on every one of its screens. */
export const SECTION_ICONS: Record<Section, LucideIcon> = {
  You: UserRound,
  "Your business": Store,
  "Your farm": Warehouse,
  "Getting paid": Wallet,
  "Your team": Users,
};

/** The section's icon in a soft tinted circle, with a quiet halo: the same on every screen of a section. */
export function SectionIcon({ section }: { section?: Section }) {
  const Icon = SECTION_ICONS[section ?? "You"];
  return (
    <span
      aria-hidden
      className="mb-4 grid size-14 place-items-center rounded-full bg-brand-subtle text-brand-fg ring-[6px] ring-brand-subtle/40"
    >
      <Icon className="size-7" strokeWidth={1.6} />
    </span>
  );
}

/**
 * Setup's done: a ring and a tick that draw themselves once in the brand's green, in a soft halo.
 * With reduced motion, the finished tick at once.
 */
export function DoneMark() {
  return (
    <span
      aria-hidden
      className="done-mark mb-4 grid size-20 place-items-center rounded-full bg-success-subtle ring-8 ring-success-subtle/40"
    >
      <svg
        viewBox="0 0 56 56"
        className="size-14 text-success"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <circle className="ring" cx="28" cy="28" r="25" strokeWidth="3" />
        <path className="tick" d="M17 29 l7.5 7.5 L39 21" strokeWidth="4" />
      </svg>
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
            {/* Filled by scale, not width: the browser only composites it, so it glides even on a slow phone. */}
            <span
              className="block h-full origin-left rounded-full bg-brand transition-transform duration-500 ease-[var(--ob-ease)] motion-reduce:transition-none"
              style={{ transform: `scaleX(${Math.min(1, Math.max(0, filled - i))})` }}
            />
          </span>
        ))}
      </div>
      <p className="flex items-center justify-between text-[13px] font-semibold text-fg-muted" aria-live="polite">
        <span key={section} className="ob-fade">
          {section}
        </span>
        <span className="font-medium text-fg-subtle">
          {index + 1} of {SECTIONS.length}
        </span>
      </p>
    </div>
  );
}

/**
 * Whether the screen's button just saved and stayed (sending an invite, say: the screen doesn't
 * change, so the button says so): its spinner turns into a drawn tick for a moment. Moving on to
 * another screen is its own answer, so that shows no tick.
 */
function useSaved(id: string, loading: boolean | undefined, error: React.ReactNode, label: string) {
  const [saved, setSaved] = React.useState(false);
  const [was, setWas] = React.useState({ id, loading: !!loading, label });
  if (was.id !== id || was.loading !== !!loading || was.label !== label) {
    setWas({ id, loading: !!loading, label });
    if (was.id === id && was.loading && !loading && !error) setSaved(true);
    // Working again, another screen, or the button now means something else (they typed): the tick goes.
    else if (loading || was.id !== id || (!was.loading && was.label !== label)) setSaved(false);
  }
  React.useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(false), 1400);
    return () => clearTimeout(t);
  }, [saved]);
  return saved;
}

/** Whether the page has scrolled under the top bar: it gets its hairline then. */
function useScrolled() {
  const [scrolled, setScrolled] = React.useState(false);
  React.useEffect(() => {
    const read = () => setScrolled(window.scrollY > 4);
    read();
    window.addEventListener("scroll", read, { passive: true });
    return () => window.removeEventListener("scroll", read);
  }, []);
  return scrolled;
}

/**
 * The five sections down the brand panel (wide screens): done ones ticked, the one they're in lit,
 * the rest waiting. The same honest count as the bar on a phone.
 */
function SectionList({ screen, order }: { screen: string | null; order: readonly string[] }) {
  const { index, share } = screen && SECTION_OF[screen] ? progressOf(screen, order) : { index: 0, share: 0 };
  const finished = share >= 1;
  return (
    <ol className="relative space-y-1" aria-label="Your progress">
      {SECTIONS.map((s, i) => {
        const done = finished || i < index;
        const current = !finished && i === index;
        const Icon = SECTION_ICONS[s];
        return (
          <li
            key={s}
            aria-current={current ? "step" : undefined}
            className={cn(
              "flex items-center gap-3.5 rounded-xl px-3 py-2.5 transition-colors",
              current && "bg-white/10",
            )}
          >
            <span
              className={cn(
                "grid size-9 shrink-0 place-items-center rounded-full border transition-colors",
                done
                  ? "border-transparent bg-white text-charcoal"
                  : current
                    ? "border-white/60 bg-white/15 text-white"
                    : "border-white/20 text-white/45",
              )}
            >
              {done ? <DrawnTick className="size-4" /> : <Icon className="size-4" strokeWidth={1.8} />}
            </span>
            <span
              className={cn(
                "text-[15px]",
                current ? "font-bold text-white" : done ? "font-medium text-white/80" : "text-white/55",
              )}
            >
              {s}
              {done && <span className="sr-only">, done</span>}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

/**
 * The page around every screen. On a phone: the top bar (back, the mark, the progress bar) over
 * one column. From 1024px: the brand panel on the left with the sections as a list, the question
 * on the right.
 */
export function OnboardingShell({
  children,
  screen = null,
  order = [],
  onBack,
  aside,
  glow = false,
}: {
  children: React.ReactNode;
  /** The screen showing, and the order of them all, for the progress; none: no progress (the welcome). */
  screen?: string | null;
  order?: readonly string[];
  onBack?: (() => void) | null;
  /** Something quiet at the top right ("Sign out"). */
  aside?: React.ReactNode;
  /** A soft wash of the brand behind the page, and no small mark at the top: the welcome shows it big. */
  glow?: boolean;
}) {
  const scrolled = useScrolled();
  const direction = useDirection(screen, order);
  const showProgress = !!screen && !!SECTION_OF[screen];
  return (
    <div className="ob-scope min-h-dvh overflow-x-clip bg-surface lg:grid lg:grid-cols-[minmax(20rem,26rem)_minmax(0,1fr)]">
      <aside className="relative hidden h-dvh flex-col justify-between gap-10 overflow-hidden bg-gradient-to-br from-charcoal via-charcoal-mid to-comb p-10 text-white lg:sticky lg:top-0 lg:flex xl:p-12">
        <Image src="/brand/fowlex-logo-horizontal-reverse.svg" alt="Fowlex" width={136} height={48} />
        <div className="relative space-y-8">
          <p className="max-w-[18rem] text-balance text-[1.75rem] font-bold leading-tight tracking-tight">
            Your farm business, set up in minutes.
          </p>
          <SectionList screen={screen} order={order} />
        </div>
        <p className="relative max-w-[20rem] text-sm leading-6 text-white/70">
          Everything saves as you go. Close this page any time and pick up where you left off, on any device.
        </p>
        <div className="pointer-events-none absolute -right-24 -top-24 size-80 rounded-full bg-white/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-20 size-72 rounded-full bg-comb/30 blur-3xl" />
      </aside>

      <div
        className={cn(
          "flex min-h-dvh flex-col",
          glow &&
            "bg-[radial-gradient(90%_45%_at_15%_0%,rgb(var(--comb)/0.09),transparent_75%),radial-gradient(70%_40%_at_95%_5%,rgb(var(--brand)/0.08),transparent_75%)]",
        )}
      >
        <div className="mx-auto flex w-full max-w-[34rem] flex-1 flex-col">
          <header
            className={cn(
              "sticky top-0 z-20 space-y-3 border-b px-4 pb-3 pt-[max(env(safe-area-inset-top),0.75rem)] transition-colors sm:px-6 lg:px-8 lg:pt-8",
              scrolled ? "border-line bg-surface" : cn("border-transparent", glow ? "bg-transparent" : "bg-surface"),
            )}
          >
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
              <span
                className={cn("flex justify-center lg:invisible", glow && "invisible")}
                aria-hidden={glow || undefined}
              >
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
            {showProgress && (
              <div className="lg:hidden">
                <Progress screen={screen} order={order} />
              </div>
            )}
          </header>
          <DirectionContext.Provider value={direction}>{children}</DirectionContext.Provider>
        </div>
      </div>
    </div>
  );
}

export type Action = {
  label: string;
  /** What it says, with a tick, just after a save that keeps the screen ("Invite sent"); the label by default. */
  savedLabel?: string;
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
  /** In place of the section icon: the welcome's mark, the done screen's tick; null for nothing. */
  icon?: React.ReactNode;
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
  const direction = React.useContext(DirectionContext);
  React.useEffect(() => {
    // Focus moves at once, not after the entrance: the screen answers while it slides in.
    (focus?.current ?? heading.current)?.focus({ preventScroll: true });
    document.scrollingElement?.scrollTo?.({ top: 0 });
    // Only when the screen changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  const saved = useSaved(id, primary.loading, error, primary.label);
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!primary.loading && !primary.disabled) onSubmit();
      }}
      className="flex flex-1 flex-col"
    >
      <main key={id} className={cn("flex-1 px-5 pb-8 pt-5 sm:px-8 sm:pt-7", enterClass(direction, false))}>
        <Question
          as="h1"
          title={title}
          hint={hint}
          headingRef={heading}
          staggered
          icon={icon === undefined ? <SectionIcon section={section} /> : icon}
        >
          {children}
        </Question>
      </main>
      <div className="sticky bottom-0 z-10 space-y-3 border-t border-line bg-surface px-5 pb-[max(env(safe-area-inset-bottom),1rem)] pt-3 sm:px-8 sm:pb-6">
        {error && (
          // Keyed by its words: a new problem shakes once; the same one again doesn't nag.
          <p
            key={typeof error === "string" ? error : undefined}
            role="alert"
            className="ob-shake flex items-start gap-2 text-sm font-medium text-danger-fg"
          >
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
            className={cn("ob-press min-h-14 text-[17px]", skip && "flex-1")}
          >
            {saved ? (
              <span className="inline-flex items-center gap-2">
                <DrawnTick className="size-5" />
                {primary.savedLabel ?? primary.label}
              </span>
            ) : (
              primary.label
            )}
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
