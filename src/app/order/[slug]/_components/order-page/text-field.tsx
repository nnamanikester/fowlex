"use client";

import * as React from "react";

import { cn } from "@/lib/utils";

export function TextField({
  id,
  label,
  hint,
  value,
  onChange,
  error,
  multiline,
  ...rest
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  error?: string;
  multiline?: boolean;
} & Omit<React.InputHTMLAttributes<HTMLInputElement>, "onChange" | "value" | "id">) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  const className = cn(
    "w-full rounded-xl border bg-surface px-4 py-3 text-[16px] text-fg outline-none transition placeholder:text-fg-subtle focus:border-charcoal focus:ring-2 focus:ring-charcoal/15",
    error ? "border-danger" : "border-line",
  );
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-sm font-semibold text-fg">
        {label}
      </label>
      {multiline ? (
        <textarea
          id={id}
          rows={2}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          placeholder={rest.placeholder}
          autoComplete={rest.autoComplete}
          className={className}
        />
      ) : (
        <input
          id={id}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          className={className}
          {...rest}
        />
      )}
      {error ? (
        <p id={`${id}-error`} className="text-[13px] font-medium text-danger-fg">
          {error}
        </p>
      ) : (
        hint && (
          <p id={`${id}-hint`} className="text-[13px] text-fg-muted">
            {hint}
          </p>
        )
      )}
    </div>
  );
}
