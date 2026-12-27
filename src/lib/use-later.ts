"use client";

import * as React from "react";

/**
 * A value a server part sent on its way (a promise passed down), or `empty` until it lands: for a
 * form that must be usable at once while what it shows beside its answers fills in (yesterday's
 * numbers, feed in stock). Never suspends. A promise that fails leaves `empty`: the form works
 * without it.
 */
export function useLater<T>(value: Promise<T> | T, empty: T): T {
  const [landed, setLanded] = React.useState<{ from: Promise<T> | T; value: T } | null>(null);
  React.useEffect(() => {
    if (!(value instanceof Promise)) return;
    let live = true;
    value.then(
      (v) => live && setLanded({ from: value, value: v }),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [value]);
  if (!(value instanceof Promise)) return value;
  return landed?.from === value ? landed.value : empty;
}
