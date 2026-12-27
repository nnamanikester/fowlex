"use client";

import * as React from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, ChevronDown, CircleCheck, CloudOff } from "lucide-react";

import { DirectionContext, useDirection, useReducedMotion } from "@/components/onboarding/motion";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { enterClass } from "@/lib/onboarding/motion";
import { useSaveState } from "@/components/offline/on-this-phone";
import { cn } from "@/lib/utils";

import { type AddFlowProps, FlowFrameContext, type Nested, NestedContext, useFlowHost } from "./frame";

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
  /**
   * The flow can't be saved on the phone (real money, proving who someone is, reaching someone
   * else): why, said with "Needs a signal." while there's none. Every other flow saves offline.
   */
  needsSignal?: string;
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
  // An add flow inside another: Back from its first question returns to the question that asked.
  const nested = React.useContext(NestedContext);
  onBack ??= nested?.back ?? null;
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
          <Button
            size="lg"
            fullWidth
            loading={primary.loading}
            onClick={primary.onClick}
            needsSignal={primary.needsSignal}
            className="ob-press"
          >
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
 *
 * It's also a frame: a pick step's "Add" (`PickStep`'s `add`) runs that kind's add flow inside it as
 * nested steps, not a second sheet on top. The flow that asked stays mounted underneath, hidden, so
 * every answer it had (and the words typed in its search) are there when the add is done or Back
 * leaves it. An add flow running inside a frame draws only its steps (`NestedFrame`).
 */
export function FlowSheet(props: FlowSheetProps) {
  const nested = React.useContext(NestedContext);
  return nested ? <NestedFrame {...props} /> : <FrameSheet {...props} />;
}

type FlowSheetProps = {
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
};

function FrameSheet({ title, onClose, index, count, step, order, bar, help, children }: FlowSheetProps) {
  const host = useFlowHost();
  const reduced = useReducedMotion();
  const [nested, setNested] = React.useState<Nested | null>(null);
  // Back from an add: the question that asked slides in again from the left.
  const [returned, setReturned] = React.useState(false);
  const [slot, setSlot] = React.useState<HTMLDivElement | null>(null);
  const def = nested ? host?.flows[nested.kind] : undefined;
  const frame = React.useMemo(() => ({ nest: (n: Nested) => setNested(n) }), []);
  const leave = React.useCallback(() => {
    setNested(null);
    setReturned(true);
  }, []);
  const inner = React.useMemo(
    () => (def ? { title: `Adding ${/^[aeiou]/.test(def.noun) ? "an" : "a"} ${def.noun}`, back: leave, slot } : null),
    [def, leave, slot],
  );
  const Add = def?.Flow as React.ComponentType<AddFlowProps> | undefined;

  return (
    <FlowFrameContext.Provider value={frame}>
      <Sheet
        open
        onClose={onClose}
        title={title}
        help={def ? undefined : help}
        footer={def ? <div ref={setSlot} /> : bar}
      >
        <div className="ob-scope">
          {Add && nested && inner && (
            <NestedContext.Provider value={inner}>
              {/* One add at a time: an add's own picks don't offer to add again (that would lose it). */}
              <FlowFrameContext.Provider value={null}>
                <div className={enterClass("forward", reduced)}>
                  <Add
                    prefill={nested.prefill}
                    onClose={leave}
                    onDone={(record) => {
                      setNested(null);
                      setReturned(false);
                      host?.added(nested.kind);
                      nested.onDone(record);
                    }}
                  />
                </div>
              </FlowFrameContext.Provider>
            </NestedContext.Provider>
          )}
          <div hidden={!!def} className={cn("space-y-6", returned && enterClass("back", reduced))}>
            {index !== undefined && count !== undefined && <FlowProgress index={index} count={count} />}
            <FlowStep id={step} order={order}>
              {children}
            </FlowStep>
          </div>
        </div>
      </Sheet>
    </FlowFrameContext.Provider>
  );
}

/** An add flow inside another flow's frame: what it adds, its own progress and step; its bar in the frame's footer. */
function NestedFrame({ index, count, step, order, bar, children }: FlowSheetProps) {
  const nested = React.useContext(NestedContext)!;
  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm font-semibold text-fg-muted">{nested.title}</p>
        {index !== undefined && count !== undefined && <FlowProgress index={index} count={count} />}
      </div>
      <FlowStep id={step} order={order}>
        {children}
      </FlowStep>
      {nested.slot && bar ? createPortal(bar, nested.slot) : null}
    </div>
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
/** What a flow's done screen says when the save is kept on the phone: never a spinner that waits. */
export const SAVED_ON_PHONE = "It sends by itself when you're online.";
/** And when the server said no to it since. */
export const NOT_SENT = "Fowlex couldn't take it. It's kept on this phone under Not sent, at the top, to put right.";

export function FlowDone({
  title = "Saved",
  offline = false,
  requestId,
  children,
  actions,
}: {
  title?: string;
  offline?: boolean;
  /** The save kept on the phone: once it has sent, the screen says so. */
  requestId?: string;
  children?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const state = useSaveState(offline ? requestId : null);
  // Kept on the phone and still there (a screen that doesn't say which save stays as it was).
  const onPhone = offline && (!requestId || state !== "sent");
  return (
    <div className="space-y-6 py-2 text-center">
      <span
        className={cn(
          "ob-pop mx-auto grid size-20 place-items-center rounded-full",
          onPhone ? "bg-warning-subtle text-warning-fg" : "bg-success-subtle text-success-fg",
        )}
      >
        {onPhone ? <CloudOff className="size-10" aria-hidden /> : <CircleCheck className="size-10" aria-hidden />}
      </span>
      <div className="space-y-2">
        <h2 className="font-display text-2xl font-bold text-fg-heading">
          {requestId && state === "refused" ? "Not sent" : onPhone ? "Saved on this phone" : offline ? "Sent" : title}
        </h2>
        {onPhone && <p className="text-fg-muted">{requestId && state === "refused" ? NOT_SENT : SAVED_ON_PHONE}</p>}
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

/**
 * A list from the page, and what was added to it in this flow (a pick step's "Add"): the new record
 * can be chosen at once, before the page's own list is fetched again.
 */
export function useAdded<T extends { id: string }>(list: readonly T[]): [T[], (record: T) => void] {
  const [added, setAdded] = React.useState<T[]>([]);
  const all = React.useMemo(() => [...list, ...added.filter((a) => !list.some((l) => l.id === a.id))], [list, added]);
  const keep = React.useCallback((record: T) => setAdded((a) => [...a, record]), []);
  return [all, keep];
}
