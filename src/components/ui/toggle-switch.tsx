"use client";

import { READ_ONLY_HINT, useCanChange } from "@/lib/read-only";
import { cn } from "@/lib/utils";

/**
 * An on/off switch: 48×28, green when on. Turning it changes a setting, so while the business only
 * reads it looks disabled, and a tap shows the plans.
 */
export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const readOnly = useCanChange();
  const blocked = !readOnly.canChange;
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      aria-disabled={blocked || undefined}
      title={blocked ? READ_ONLY_HINT : undefined}
      disabled={disabled}
      onClick={() => (blocked ? readOnly.blocked() : !disabled && onChange(!checked))}
      className={cn(
        "focus-ring relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors",
        checked ? "bg-success" : "bg-line-strong",
        (disabled || blocked) && "cursor-not-allowed opacity-50",
      )}
    >
      <span
        className={cn(
          "inline-block size-5 rounded-full bg-white shadow-button transition-transform",
          checked ? "translate-x-6" : "translate-x-1",
        )}
      />
    </button>
  );
}
