"use client";

import Link from "next/link";

import { Field } from "@/components/auth";
import { bigInput, OnboardingShell, Screen } from "@/components/onboarding/flow";
import { Input } from "@/components/ui/input";
import { actionFor, bestFor } from "@/lib/onboarding/plans";
import { firstName, type SignupInterval } from "@/lib/onboarding/rules";
import type { SignupView } from "@/lib/onboarding/signup";
import type { PriceSettings } from "@/lib/billing/price";
import type { PublicPlan } from "@/lib/plans/service";
import type { Source } from "@/lib/onboarding/source";
import { cn } from "@/lib/utils";

import { PlanPicker } from "../plan-picker";
import { CodeFields } from "./code-fields";
import { FarmChoices } from "./farm-choices";
import { HaveToHand } from "./have-to-hand";
import { KeepChoices } from "./keep-choices";
import { ORDER } from "./helpers";
import { PasswordFields } from "./password-fields";
import { useSignup } from "./use-signup";
import { WelcomeMark } from "./welcome-mark";

export function SignupFlow({
  view: initial,
  plan,
  interval,
  plans = [],
  vat = { vatOn: false, vatRate: 0 },
  source = null,
}: {
  /** Where someone who already signed up stopped; null for someone new. */
  view: SignupView | null;
  /** The plan and interval the marketing site's button chose. */
  plan?: string | null;
  interval?: SignupInterval | null;
  /** The plans to choose from, as the database has them now (none: no plan screen). */
  plans?: PublicPlan[];
  /** VAT as Fowlex charges it, for what "Pay" will take. */
  vat?: PriceSettings;
  /** The campaign tags on the link they came by (utm_source…), kept with the account. */
  source?: Source | null;
}) {
  const s = useSignup({ view: initial, plan, interval, plans, vat, source });
  const {
    view,
    chosen,
    setChosen,
    paying,
    setPaying,
    screen,
    name,
    setName,
    phone,
    setPhone,
    email,
    setEmail,
    businessName,
    setBusinessName,
    keeps,
    farms,
    farmCount,
    setErrors,
    problem,
    busy,
    changingEmail,
    field,
    go,
    back,
    submit,
    changeEmail,
    err,
    typed,
    dial,
  } = s;

  const body = (() => {
    switch (screen) {
      case "welcome":
        return (
          <Screen
            id={screen}

            icon={<WelcomeMark />}
            title="Let's set up your farm business"
            hint="Stop any time: we keep your place, on this phone or any other."
            primary={{ label: "Start" }}
            onSubmit={submit}
            below={
              <>
                Already have an account?{" "}
                <Link href="/auth/login" className="focus-ring rounded-sm font-semibold text-brand-fg hover:underline">
                  Sign in
                </Link>
              </>
            }
          >
            <HaveToHand />
          </Screen>
        );
      case "name":
        return (
          <Screen
            id={screen}
            section="You"
            title="What's your name?"
            hint="As your team and customers know you."
            primary={{ label: "Continue" }}
            onSubmit={submit}
            focus={field}
          >
            <Field id="name" label="Full name" error={err("name")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  ref={field}
                  value={name}
                  onChange={typed("name", setName)}
                  autoComplete="name"
                  autoCapitalize="words"
                  enterKeyHint="next"
                  maxLength={80}
                  className={bigInput}
                />
              )}
            </Field>
            {/* Their name, in the greeting, as they type it: the first hello. */}
            <p aria-hidden className="mt-6 min-h-8 text-2xl font-semibold tracking-tight text-fg-heading">
              {firstName(name) && (
                <span key="hello" className="ob-item inline-block">
                  Nice to meet you, <span className="text-brand-fg [overflow-wrap:anywhere]">{firstName(name)}</span>.
                </span>
              )}
            </p>
          </Screen>
        );
      case "phone":
        return (
          <Screen
            id={screen}
            section="You"
            title={`What's your phone number, ${firstName(name)}?`}
            hint="So we can reach you about your account. We never share it."
            primary={{ label: "Continue" }}
            onSubmit={submit}
            focus={field}
          >
            <Field id="phone" label="Phone number" error={err("phone")} hint="Like 0803 123 4567.">
              {(a11y) => (
                <div className="flex gap-2">
                  <span
                    className="num grid min-h-14 shrink-0 place-items-center rounded-xl border border-line-strong bg-surface-subtle px-4 text-[18px] text-fg-muted"
                    aria-hidden
                  >
                    {dial}
                  </span>
                  <Input
                    {...a11y}
                    ref={field}
                    value={phone}
                    onChange={typed("phone", setPhone)}
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel-national"
                    enterKeyHint="next"
                    maxLength={20}
                    className={cn(bigInput, "num")}
                  />
                </div>
              )}
            </Field>
          </Screen>
        );
      case "email":
        return (
          <Screen
            id={screen}
            section="You"
            title="What's your email?"
            hint="You'll sign in with it, and we'll send your receipts there."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            focus={field}
          >
            <Field
              id="email"
              label="Email"
              error={
                err("email") && (
                  <>
                    {err("email")}{" "}
                    {err("email")?.includes("Sign in") && (
                      <Link href={`/auth/login?email=${encodeURIComponent(email.trim())}`} className="underline">
                        Go to sign in
                      </Link>
                    )}
                  </>
                )
              }
            >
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
                  enterKeyHint="next"
                  className={bigInput}
                />
              )}
            </Field>
          </Screen>
        );
      case "password":
        return (
          <Screen
            id={screen}
            section="You"
            title="Make a password"
            hint={
              <>
                You&apos;ll sign in with <strong className="font-semibold text-fg">{email.trim()}</strong> and this
                password.
              </>
            }
            primary={{ label: "Create my account", loading: busy }}
            onSubmit={submit}
            focus={field}
            error={problem}
          >
            <PasswordFields s={s} />
          </Screen>
        );
      case "code":
        return (
          <Screen
            id={screen}
            section="You"
            title="Check your email"
            hint={
              changingEmail ? (
                "Fix the email, and we'll send a new code there."
              ) : (
                <>
                  We sent a 6-digit code to{" "}
                  <strong className="font-semibold text-fg [overflow-wrap:anywhere]">{view?.email}</strong>. Type it
                  here, or tap the button in the email.
                </>
              )
            }
            primary={changingEmail ? { label: "Send the code", loading: busy } : { label: "Confirm", loading: busy }}
            onSubmit={changingEmail ? changeEmail : submit}
            skip={changingEmail ? null : { label: "Do this later", onSkip: () => go("business") }}
            error={problem}
            focus={field}
            below={
              changingEmail ? null : (
                <span className="text-[13px]">
                  Until it&apos;s confirmed, you can&apos;t take payments online or invite your team.
                </span>
              )
            }
          >
            <CodeFields s={s} />
          </Screen>
        );
      case "business":
        return (
          <Screen
            id={screen}
            section="Your business"
            title="What's your business called?"
            hint="The name your customers know you by. It goes on your invoices, and you can change it later."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            focus={field}
            error={problem}
          >
            <Field id="businessName" label="Business name" error={err("businessName")} hint="Like Sunrise Poultry.">
              {(a11y) => (
                <Input
                  {...a11y}
                  ref={field}
                  value={businessName}
                  onChange={typed("businessName", setBusinessName)}
                  autoComplete="organization"
                  autoCapitalize="words"
                  maxLength={120}
                  className={bigInput}
                />
              )}
            </Field>
          </Screen>
        );
      case "keeps":
        return (
          <Screen
            id={screen}
            section="Your business"
            title="What do you keep?"
            hint="Choose all that apply. We'll set Fowlex up for them."
            primary={{ label: "Continue", loading: busy, disabled: false }}
            onSubmit={submit}
            error={err("keeps") ?? problem}
          >
            <KeepChoices s={s} />
          </Screen>
        );
      case "farms":
        return (
          <Screen
            id={screen}
            section="Your business"
            title="How many farms do you run?"
            hint="A farm is one place with its own houses (pens). You'll set up the first one next."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            error={err("farms") ?? problem}
          >
            <FarmChoices s={s} />
          </Screen>
        );
      case "plan": {
        const picked = plans.find((p) => p.key === (chosen ?? bestFor(plans, { keeps, farms })?.key));
        const best = bestFor(plans, { keeps, farms });
        return (
          <Screen
            id={screen}
            section="Your business"
            title="Choose your plan"
            hint="Change it any time as your farm grows. Prices are per business, not per person."
            primary={{
              label: picked ? actionFor(picked, paying, vat, farmCount).label : "Choose a plan",
              loading: busy,
            }}
            onSubmit={submit}
            error={err("plan") ?? problem}
          >
            <PlanPicker
              plans={plans}
              chosen={picked?.key ?? null}
              onChoose={(key) => {
                setErrors({});
                setChosen(key);
              }}
              interval={paying}
              onInterval={setPaying}
              best={best}
              vat={vat}
              farms={farmCount}
            />
          </Screen>
        );
      }
    }
  })();

  return (
    <OnboardingShell
      onBack={back ? () => go(back) : null}
      screen={screen === "welcome" ? null : screen}
      order={ORDER}
      glow={screen === "welcome"}
    >
      {body}
    </OnboardingShell>
  );
}
