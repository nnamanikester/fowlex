"use client";

import * as React from "react";
import { ArrowLeft, ArrowRight, ChevronDown, CircleCheck, CloudOff } from "lucide-react";

import { DirectionContext, useDirection, useReducedMotion } from "@/components/onboarding/motion";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { enterClass } from "@/lib/onboarding/motion";
import { cn } from "@/lib/utils";

/*
 * Guided flows (docs/flows.md): every form in the business app becomes one question a screen,
 * like the daily log but shorter. The rules:
 *
 * - Ask only what Fowlex can't work out: today is the day, the only batch is the batch, the last
 *   supplier, price or way of paying is chosen already and shown as "Usually X", one tap to change.
 * - One decision a screen, with big answers (buttons, counters, bag levels); a number pad only for
 *   numbers.
 * - It ends on one plain sentence to confirm ("Bought 4 sachets of Amprolium from Feed mill for
 *   ₦6,000 on 20 Nov, paid in cash.").
 * - What's rarely needed sits behind "More detail".
 * - Back keeps every answer: the answers live in the flow's own state, never in the screen.
 * - Motion is onboarding's (CSS only, under 350ms, a fade with reduced motion).
 */

/** Where a flow is, which way it moved, and the moves: answers stay in the caller's state, so Back keeps them. */
export function useFlow<S extends string>(order: readonly S[], first: S = order[0]) {
  const [at, setAt] = React.useState<S>(first);
  // The order can change as answers add or skip steps: where it is now always counts.
  const index = Math.max(0, order.indexOf(at));
  const go = React.useCallback((step: S) => setAt(step), []);
  const next = () => index < order.length - 1 && setAt(order[index + 1]);
  const back = index > 0 ? () => setAt(order[index - 1]) : null;
  return { at, go, next, back, index, count: order.length, order };
}

/**
 * "Step 2 of 5" and a bar that fills as it goes (by scale, so it only composites). Until the answer
 * that decides the path is given, `count` is null: it says "Step 1" and promises no total, so the
 * count never jumps.
 */
export function FlowProgress({ index, count }: { index: number; count: number | null }) {
  const share = count === null ? 0 : count > 1 ? index / (count - 1) : 1;
  return (
    <div className="space-y-1.5">
      <p className="text-sm font-semibold text-fg-muted" aria-live="polite">
        Step {index + 1}
        {count !== null && ` of ${count}`}
      </p>
      <div
        {...(count !== null && {
          role: "progressbar",
          "aria-label": "How far along",
          "aria-valuemin": 0,
          "aria-valuemax": 100,
          "aria-valuenow": Math.round(share * 100),
        })}
        className="h-1.5 overflow-hidden rounded-full bg-surface-muted"
      >
        <span
          className="block h-full origin-left rounded-full bg-brand transition-transform duration-300 ease-[var(--ob-ease)] motion-reduce:transition-none"
          style={{ transform: `scaleX(${Math.max(0.04, share)})` }}
        />
      </div>
    </div>
  );
}

/** A step arriving: it slides in the way the flow moved (onboarding's motion), or fades with reduced motion. */
export function FlowStep({ id, order, children }: { id: string; order: readonly string[]; children: React.ReactNode }) {
  const direction = useDirection(id, order);
  const reduced = useReducedMotion();
  return (
    <DirectionContext.Provider value={direction}>
      <div key={id} className={enterClass(direction, reduced)}>
        {children}
      </div>
    </DirectionContext.Provider>
  );
}

export type FlowAction = {
  label: React.ReactNode;
  onClick: () => void;
  loading?: boolean;
  icon?: React.ReactNode;
};

/**
 * The bar at the bottom of a flow: what stops it going on (said once it's tried), Back (an arrow
 * that keeps the answers), and the one main button (Next, or the confirm step's Save). A step that
 * goes on by a tap on its answer has no main button.
 */
export function FlowBar({
  onBack,
  primary,
  problem,
  busy = false,
}: {
  onBack: (() => void) | null;
  primary?: FlowAction | null;
  problem?: React.ReactNode;
  busy?: boolean;
}) {
  return (
    <div className="space-y-2">
      {problem && (
        <p
          role="alert"
          key={typeof problem === "string" ? problem : undefined}
          className="ob-shake rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg"
        >
          {problem}
        </p>
      )}
      <div className="flex gap-3">
        {onBack && (
          <Button size="lg" variant="secondary" onClick={onBack} disabled={busy} aria-label="Back">
            <ArrowLeft />
          </Button>
        )}
        {primary && (
          <Button size="lg" fullWidth loading={primary.loading} onClick={primary.onClick} className="ob-press">
            {primary.icon}
            {primary.label}
          </Button>
        )}
      </div>
    </div>
  );
}

/** The Next button's action, with its arrow. */
export const nextAction = (onClick: () => void): FlowAction => ({
  label: (
    <>
      Next <ArrowRight />
    </>
  ),
  onClick,
});

/**
 * A flow in a sheet (beside the page from md, from the bottom on a phone): its name at the top, the
 * progress, the step, and the bar at the bottom.
 */
export function FlowSheet({
  title,
  onClose,
  index,
  count,
  step,
  order,
  bar,
  help,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Where it is, for the progress; omitted on the saved screen. `count` null until the path is chosen. */
  index?: number;
  count?: number | null;
  /** The step showing, and the order of them all, for the direction it slides. */
  step: string;
  order: readonly string[];
  bar?: React.ReactNode;
  help?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Sheet open onClose={onClose} title={title} help={help} footer={bar}>
      <div className="ob-scope space-y-6">
        {index !== undefined && count !== undefined && <FlowProgress index={index} count={count} />}
        <FlowStep id={step} order={order}>
          {children}
        </FlowStep>
      </div>
    </Sheet>
  );
}

/** The flow's last step: what will be saved, in one plain sentence, big. */
export function ConfirmSentence({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-line bg-surface p-5 text-xl font-semibold leading-8 text-fg" data-confirm>
      {children}
    </p>
  );
}

/** Saved: a tick (or, with no signal, kept on the phone), the sentence of what was saved, and what next. */
export function FlowDone({
  title = "Saved",
  offline = false,
  children,
  actions,
}: {
  title?: string;
  offline?: boolean;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div className="space-y-6 py-2 text-center">
      <span
        className={cn(
          "ob-pop mx-auto grid size-20 place-items-center rounded-full",
          offline ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
        )}
      >
        {offline ? <CloudOff className="size-10" aria-hidden /> : <CircleCheck className="size-10" aria-hidden />}
      </span>
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-bold text-fg-heading">{offline ? "Saved on this phone" : title}</h2>
        {offline && <p className="text-fg-muted">There&apos;s no signal. It sends by itself when there is.</p>}
      </div>
      {children && <div className="text-left text-lg text-fg">{children}</div>}
      {actions}
    </div>
  );
}

/** What's rarely needed, folded away until asked for. */
export function MoreDetail({
  label = "More detail",
  open: controlled,
  onOpenChange,
  children,
}: {
  label?: string;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  children: React.ReactNode;
}) {
  const [own, setOwn] = React.useState(false);
  const open = controlled ?? own;
  const id = React.useId();
  return (
    <div className="rounded-2xl border border-line">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (onOpenChange ?? setOwn)(!open)}
        className="focus-ring flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl px-4 text-left text-base font-semibold text-fg"
      >
        {label}
        <ChevronDown
          className={cn("size-5 text-fg-subtle transition-transform duration-200", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open && (
        <div id={id} className="ob-fade space-y-5 border-t border-line p-4">
          {children}
        </div>
      )}
    </div>
  );
}
