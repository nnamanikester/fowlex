"use client";

import { Stagger } from "@/components/onboarding/motion";
import { Choice } from "@/components/simple-flow";
import { KEEP_LABELS, KEEPS } from "@/lib/onboarding/rules";

import { KEEP_ICONS } from "./helpers";
import type { Signup } from "./use-signup";

/** What they keep: as many as apply. */
export function KeepChoices({ s }: { s: Signup }) {
  const { keeps, setKeeps, setErrors } = s;
  return (
    <Stagger className="space-y-3" role="group" aria-label="What you keep">
      {KEEPS.map((k) => (
        <Choice
          key={k}
          mark="check"
          selected={keeps.includes(k)}
          onSelect={() => {
            setErrors({});
            setKeeps((now) =>
              now.includes(k) ? now.filter((x) => x !== k) : KEEPS.filter((x) => x === k || now.includes(x)),
            );
          }}
          icon={KEEP_ICONS[k]}
          title={KEEP_LABELS[k].title}
          detail={KEEP_LABELS[k].detail}
        />
      ))}
    </Stagger>
  );
}
