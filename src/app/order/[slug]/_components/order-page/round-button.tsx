"use client";

import * as React from "react";

export function RoundButton({
  label,
  disabled,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      className="focus-ring grid size-12 shrink-0 place-items-center rounded-full border border-line-strong bg-surface text-fg transition active:scale-95 disabled:opacity-40 [&_svg]:size-6"
    >
      {children}
    </button>
  );
}
