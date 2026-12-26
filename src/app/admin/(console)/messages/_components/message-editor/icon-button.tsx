"use client";

import * as React from "react";

export function IconButton({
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
      className="focus-ring grid size-8 place-items-center rounded-lg text-fg-muted hover:bg-surface hover:text-fg disabled:opacity-30"
    >
      {children}
    </button>
  );
}
