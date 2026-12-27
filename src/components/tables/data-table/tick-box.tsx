"use client";

/** A row's tick box: clicking it never opens the row. */
export function TickBox({ label, checked, onChange }: { label: string; checked: boolean; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      checked={checked}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="size-4 cursor-pointer accent-brand-solid"
    />
  );
}
