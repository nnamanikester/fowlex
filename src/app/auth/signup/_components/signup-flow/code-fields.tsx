"use client";

import { Field } from "@/components/auth";
import { CodeInput } from "@/components/onboarding/code-input";
import { bigInput } from "@/components/onboarding/flow";
import { Input } from "@/components/ui/input";

import type { Signup } from "./use-signup";

/** The emailed code (sent again, or to another email), or the email to send it to. */
export function CodeFields({ s }: { s: Signup }) {
  const {
    view,
    email,
    setEmail,
    code,
    setCode,
    codeOk,
    errors,
    setErrors,
    busy,
    changingEmail,
    setChangingEmail,
    wait,
    field,
    confirm,
    resend,
    err,
    typed,
  } = s;
  return (
    <>
      {changingEmail ? (
        <div className="space-y-4">
          <Field id="email" label="Email" error={err("email")}>
            {(a11y) => (
              <Input
                {...a11y}
                ref={field}
                value={email}
                onChange={typed("email", setEmail)}
                type="email"
                inputMode="email"
                autoComplete="email"
                autoCapitalize="none"
                spellCheck={false}
                className={bigInput}
              />
            )}
          </Field>
          <button
            type="button"
            onClick={() => setChangingEmail(false)}
            className="focus-ring min-h-11 rounded-lg text-[15px] font-semibold text-brand-fg"
          >
            Keep {view?.email}
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          <Field id="code" label="Code" error={err("code")}>
            {(a11y) => (
              <CodeInput
                ref={field}
                id={a11y.id}
                value={code}
                onChange={(v) => {
                  setCode(v);
                  if (errors.code) setErrors({});
                }}
                onComplete={(v) => void confirm(v)}
                invalid={!!err("code")}
                describedBy={a11y["aria-describedby"]}
                disabled={busy || codeOk}
                success={codeOk}
              />
            )}
          </Field>
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[15px]">
            <button
              type="button"
              onClick={resend}
              disabled={wait > 0}
              className="focus-ring min-h-11 rounded-lg font-semibold text-brand-fg disabled:text-fg-subtle"
            >
              {wait > 0 ? `Send again in ${wait}s` : "Send the code again"}
            </button>
            <button
              type="button"
              onClick={() => {
                setEmail(view?.email ?? "");
                setChangingEmail(true);
              }}
              className="focus-ring min-h-11 rounded-lg font-semibold text-fg-muted hover:text-fg"
            >
              Wrong email?
            </button>
          </div>
        </div>
      )}
    </>
  );
}
