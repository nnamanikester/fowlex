"use client";

import * as React from "react";

/** Where a value on its way stands: still `waiting`, `landed` (with it), or `failed`. */
export type Later<T> = { state: "waiting" } | { state: "landed"; value: T } | { state: "failed"; error: unknown };

/**
 * A value a server part sent on its way (a promise passed down), and where it stands: for a part of
 * a screen that must be usable at once while what it shows beside its answers fills in (yesterday's
 * numbers, a list's history, the month's costs). Never suspends. A plain value has landed already.
 */
export function useLaterState<T>(value: Promise<T> | T): Later<T> {
  const [settled, setSettled] = React.useState<{ from: Promise<T>; later: Later<T> } | null>(null);
  React.useEffect(() => {
    if (!(value instanceof Promise)) return;
    let live = true;
    value.then(
      (v) => live && setSettled({ from: value, later: { state: "landed", value: v } }),
      (error) => live && setSettled({ from: value, later: { state: "failed", error } }),
    );
    return () => {
      live = false;
    };
  }, [value]);
  if (!(value instanceof Promise)) return { state: "landed", value };
  return settled?.from === value ? settled.later : { state: "waiting" };
}

/**
 * The value on its way, or `empty` until it lands: for a form that must work without it. One that
 * fails leaves `empty`: the form works without it.
 */
export function useLater<T>(value: Promise<T> | T, empty: T): T {
  const later = useLaterState(value);
  return later.state === "landed" ? later.value : empty;
}
