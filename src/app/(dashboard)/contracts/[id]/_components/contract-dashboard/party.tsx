"use client";

export function Party({ role, name, lines }: { role: string; name: string; lines: (string | false | undefined)[] }) {
  return (
    <div className="space-y-1.5 rounded-xl bg-surface-subtle p-4">
      <p className="text-sm text-fg-muted">{role}</p>
      <p className="font-semibold text-fg-heading">{name || "Not set"}</p>
      {lines.filter(Boolean).map((l) => (
        <p key={String(l)} className="text-sm text-fg [overflow-wrap:anywhere]">
          {l}
        </p>
      ))}
    </div>
  );
}
