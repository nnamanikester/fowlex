"use client";

import * as React from "react";
import Link from "next/link";
import { Banknote, CalendarDays, CreditCard, HandCoins, Landmark, Send, Warehouse } from "lucide-react";

import type { Paid } from "./chicks-words";
import { Choice, FlowSheet, type Option } from "@/components/flow";
import { EmptyState } from "@/components/kit";
import { Field } from "@/components/auth";
import { Input } from "@/components/ui/input";
import { addDays } from "@/lib/dates";

/* What the batch and hatchery flows share: the words for a day, the phone's memory of the usual answer, and two small steps. */

export const n = (x: number) => x.toLocaleString("en-NG");
export const weekday = (d: string) =>
  new Intl.DateTimeFormat("en-NG", { weekday: "long", day: "numeric", month: "short", timeZone: "UTC" }).format(
    new Date(`${d}T00:00:00Z`),
  );
export const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
export const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
export const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/** Tomorrow, in 2 or 3 days (with their weekday), or another day. Never before today. */
export function PickupDay({
  today,
  value,
  onChange,
}: {
  today: string;
  value: string | null;
  onChange: (day: string) => void;
}) {
  const fixed = [1, 2, 3].map((d) => ({
    day: addDays(today, d),
    label: d === 1 ? "Tomorrow" : `In ${d} days`,
  }));
  const [other, setOther] = React.useState(() => !!value && !fixed.some((f) => f.day === value));
  return (
    <div className="space-y-3">
      <div className="grid gap-3">
        {fixed.map((f) => (
          <Choice
            key={f.day}
            selected={!other && value === f.day}
            onSelect={() => {
              setOther(false);
              onChange(f.day);
            }}
            title={f.label}
            detail={weekday(f.day)}
          />
        ))}
        <Choice
          selected={other}
          onSelect={() => setOther(true)}
          title="Another day"
          icon={<CalendarDays aria-hidden />}
        />
      </div>
      {other && (
        <Field id="pickupOn" label="Which day?">
          {(a11y) => (
            <Input
              {...a11y}
              type="date"
              min={today}
              value={value ?? ""}
              onChange={(e) => e.target.value && onChange(e.target.value)}
              className="h-14 text-lg sm:text-lg"
            />
          )}
        </Field>
      )}
    </div>
  );
}

/** A small whole number under More detail. */
export function WholeField({
  id,
  label,
  hint,
  value,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <Field id={id} label={label} hint={hint}>
      {(a11y) => (
        <Input
          {...a11y}
          inputMode="numeric"
          className="num"
          value={String(value)}
          onChange={(e) => onChange(Number.parseInt(e.target.value.replace(/\D/g, "") || "0", 10))}
        />
      )}
    </Field>
  );
}

/** Chicks go into a house: with none, and no way to add one here, where to add them. */
export function NoHouses({
  title,
  help,
  canManageHouses,
  onClose,
}: {
  title: string;
  help: React.ReactNode;
  canManageHouses: boolean;
  onClose: () => void;
}) {
  return (
    <FlowSheet title={title} help={help} onClose={onClose} step="none" order={["none"]}>
      <EmptyState
        icon={<Warehouse />}
        title="Add a house first"
        description={
          canManageHouses
            ? "Chicks go into a house. Add your houses, with how many birds each holds."
            : "Chicks go into a house. Ask an owner to add the farm's houses in Settings."
        }
        action={
          canManageHouses ? (
            <Link href="/settings/houses" className="font-semibold text-brand-fg underline">
              Add houses
            </Link>
          ) : undefined
        }
      />
    </FlowSheet>
  );
}

/**
 * How the chicks are paid for. Pay now with Paystack only when it can work (an owner, online
 * payments, a hatchery with a checked bank account): `payTo` is that hatchery's name, or null.
 */
export function paidChoices(payTo: string | null): Option<Paid>[] {
  return [
    ...(payTo
      ? [
          {
            value: "paystack" as const,
            title: "Pay now with Paystack",
            detail: `To ${payTo}'s account. You confirm next.`,
            icon: <Send aria-hidden />,
          },
        ]
      : []),
    { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
    { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
    { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
    {
      value: "later",
      title: "Still owed",
      detail: "Shows as owed to the hatchery until it's paid",
      icon: <HandCoins aria-hidden />,
    },
  ];
}
