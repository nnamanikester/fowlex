"use client";

import * as React from "react";
import { Banknote, CreditCard, HandCoins, Landmark } from "lucide-react";

import { Field } from "@/components/auth";
import { BagLevel, CountStep, type Option } from "@/components/flow";
import type { PaidHow } from "@/lib/inventory/flow";
import { bagPart } from "@/lib/logs/rules";

/*
 * Pieces the store's flows share: paid or owed, the way last chosen, and how much of an item (bags
 * as full bags and how full the open one is, the way the store count and Phase 14's counts ask it).
 */

export const PAID: Option<PaidHow>[] = [
  { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
  { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
  { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
  { value: "later", title: "Still owed", detail: "Shows as owed until it's paid", icon: <HandCoins aria-hidden /> },
];

/** The way the person last paid for something, kept on this phone (shared with Spend money). */
const METHOD_KEY = "fowlex.spend.method";
export const lastMethod = (): PaidHow | null => {
  try {
    const kept = window.localStorage.getItem(METHOD_KEY);
    return PAID.some((p) => p.value === kept) ? (kept as PaidHow) : null;
  } catch {
    return null;
  }
};
export const keepMethod = (method: PaidHow) => {
  try {
    window.localStorage.setItem(METHOD_KEY, method);
  } catch {
    // Private browsing: it's only a convenience.
  }
};

const ROUND = 1e-9;
/** Full bags and the open one's part, from a number of bags. */
const split = (n: number) => {
  const whole = Math.floor(n + ROUND);
  return { whole, part: Math.max(0, n - whole) };
};

/**
 * How much of an item: bags as the full bags and how full the open one is (judged by eye, never
 * measured), anything else with a big counter.
 */
export function AmountOf({
  id,
  item,
  value,
  onChange,
  invalid,
  whole = "Full bags",
  open = "And the open bag?",
  openLabel,
  describe,
}: {
  id: string;
  item: { name: string; unit: string };
  value: number;
  onChange: (n: number) => void;
  invalid?: boolean;
  /** What the full bags' counter is called. */
  whole?: string;
  /** What the open bag's question says. */
  open?: string;
  /** The bag's own label, read with it. */
  openLabel?: string;
  describe?: (part: number) => string;
}) {
  if (item.unit !== "bag")
    return (
      <CountStep
        id={id}
        label={`${item.unit[0].toUpperCase()}${item.unit.slice(1)}s`}
        unit={item.unit}
        value={value}
        onChange={onChange}
        invalid={invalid}
      />
    );
  const { whole: bags, part } = split(value);
  return (
    <div className="space-y-8">
      <CountStep id={id} label={whole} unit="bag" value={bags} onChange={(n) => onChange(n + part)} invalid={invalid} />
      <Field id={`${id}-open`} label={open}>
        {(a11y) => (
          <BagLevel
            id={a11y.id}
            label={openLabel ?? `How full is the open bag of ${item.name}?`}
            value={part}
            onChange={(p) => onChange(bags + p)}
            describe={describe ?? ((p) => (p ? `${bagPart(p)} of a bag` : "No open bag"))}
            describedBy={a11y["aria-describedby"]}
          />
        )}
      </Field>
    </div>
  );
}
