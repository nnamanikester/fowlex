"use client";

import * as React from "react";
import { Send } from "lucide-react";
import { Field } from "@/components/auth";
import { bigInput } from "@/components/onboarding/flow";
import { Stagger } from "@/components/onboarding/motion";
import { Input } from "@/components/ui/input";
import { TEAM_CHOICES } from "@/lib/onboarding/rules";
import { cn } from "@/lib/utils";

import { type Setup } from "./use-setup";

/** Setup's "team" screen: what it asks. */
export function TeamStep({ s }: { s: Setup }) {
  const { view, invitee, setInvitee, role, setRole, setErrors, confirmBlock } = s;
  const sentTo = view.team.invites;
  return (
    <>
      {!view.emailConfirmed ? (
        confirmBlock
      ) : (
        <div className="space-y-6">
          {sentTo.length > 0 && (
            <ul className="space-y-2" aria-label="Invited">
              {sentTo.map((i) => (
                <li key={i.email} className="ob-fly flex items-center gap-3 rounded-xl bg-success-subtle/60 px-4 py-3">
                  <Send className="size-4 shrink-0 text-success-fg" aria-hidden />
                  <span className="min-w-0 flex-1 text-[15px] [overflow-wrap:anywhere]">{i.email}</span>
                  <span className="text-sm text-fg-muted">
                    {TEAM_CHOICES.find((c) => c.role === i.role)?.title ?? i.role}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Field
            id="invitee"
            label={sentTo.length ? "Invite someone else" : "Their email"}
            hint="Farm hands without email can be added from Settings later."
          >
            {(a11y) => (
              <Input
                {...a11y}
                value={invitee}
                onChange={(e) => {
                  setInvitee(e.target.value);
                  setErrors({});
                }}
                type="email"
                inputMode="email"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="musa@gmail.com"
                className={bigInput}
              />
            )}
          </Field>
          <fieldset className="space-y-2.5">
            <legend className="mb-2.5 text-sm font-semibold text-fg">What do they do?</legend>
            <Stagger className="space-y-2.5" from={5}>
              {TEAM_CHOICES.map((c) => (
                <label
                  key={c.role}
                  className={cn(
                    "flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border-2 px-4 py-3 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand",
                    role === c.role ? "border-brand bg-brand-subtle/60" : "border-line",
                  )}
                >
                  <input
                    type="radio"
                    name="role"
                    value={c.role}
                    checked={role === c.role}
                    onChange={() => setRole(c.role)}
                    className="mt-1 size-5 shrink-0 accent-[rgb(var(--brand))]"
                  />
                  <span>
                    <span className="block text-[16px] font-semibold text-fg">{c.title}</span>
                    <span className="block text-sm text-fg-muted">{c.detail}</span>
                  </span>
                </label>
              ))}
            </Stagger>
          </fieldset>
        </div>
      )}
    </>
  );
}
