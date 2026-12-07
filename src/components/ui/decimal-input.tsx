"use client";

import * as React from "react";

import { Input } from "./input";
import { decimalText, parseDecimal } from "@/lib/numbers";

type DecimalInputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, "value" | "onChange" | "type"> & {
  /** The number, or null when empty. */
  value: number | null;
  onValueChange: (value: number | null) => void;
  /** Places allowed after the point. */
  decimals?: number;
};

/**
 * A number with a decimal point, typed on any phone: "1,8" and "1.8" are both 1.8 (a European
 * keyboard shows a comma). What's typed stays as typed while it's half done ("87.", "1,"), so the
 * point never disappears under a finger; the form gets the number.
 */
export const DecimalInput = React.forwardRef<HTMLInputElement, DecimalInputProps>(
  ({ value, onValueChange, decimals = 3, ...props }, ref) => {
    const [text, setText] = React.useState(() => (value === null ? "" : String(value)));
    // A value set from outside (a reset, a loaded record) replaces what's shown, while rendering.
    const [shown, setShown] = React.useState(value);
    if (value !== shown) {
      setShown(value);
      if (parseDecimal(text, decimals) !== value) setText(value === null ? "" : String(value));
    }
    return (
      <Input
        ref={ref}
        inputMode="decimal"
        autoComplete="off"
        {...props}
        value={text}
        onChange={(e) => {
          const next = decimalText(e.target.value, decimals);
          const n = parseDecimal(next, decimals);
          setText(next);
          setShown(n);
          onValueChange(n);
        }}
      />
    );
  },
);
DecimalInput.displayName = "DecimalInput";
