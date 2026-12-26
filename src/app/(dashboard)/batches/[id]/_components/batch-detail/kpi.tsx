"use client";

export function Kpi({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div>
      <dt className="text-xs font-semibold text-fg-muted">{label}</dt>
      <dd className="num text-xl font-semibold text-fg">{value}</dd>
      <dd className="text-xs text-fg-subtle">{hint}</dd>
    </div>
  );
}
