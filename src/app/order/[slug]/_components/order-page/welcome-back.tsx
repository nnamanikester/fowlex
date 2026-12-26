"use client";

/** A returning customer: their details are filled in, with a way out if it isn't them. */
export function WelcomeBack({ name, onNotYou }: { name: string; onNotYou: () => void }) {
  return (
    <p className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-surface px-4 py-3 text-sm text-fg">
      <span>
        Welcome back, <strong>{name.split(" ")[0]}</strong>. Your details are filled in.
      </span>
      <button type="button" className="focus-ring rounded font-semibold text-brand-fg" onClick={onNotYou}>
        Not you?
      </button>
    </p>
  );
}
