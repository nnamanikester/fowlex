"use client";

import * as React from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bird, Check, Clock, Drumstick, Egg, House, Landmark, MapPin } from "lucide-react";

import { Field, PasswordInput } from "@/components/auth";
import { CodeInput } from "@/components/onboarding/code-input";
import { Stagger, useReducedMotion } from "@/components/onboarding/motion";
import { bigInput, OnboardingShell, Screen } from "@/components/onboarding/flow";
import { Choice } from "@/components/simple-flow";
import { Input } from "@/components/ui/input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { PASSWORD_MIN } from "@/lib/auth/password";
import { PRIVACY_URL, TERMS_URL } from "@/lib/legal";
import {
  FARM_BAND_LABELS,
  FARM_BANDS,
  FARMS_IN,
  type FarmBand,
  firstName,
  isEmail,
  type Keep,
  KEEP_LABELS,
  KEEPS,
  type SignupInterval,
} from "@/lib/onboarding/rules";
import type { SignupView } from "@/lib/onboarding/signup";
import { actionFor, bestFor, farmsFor } from "@/lib/onboarding/plans";
import type { PriceSettings } from "@/lib/billing/price";
import type { PublicPlan } from "@/lib/plans/service";
import { PlanPicker } from "./plan-picker";
import { COUNTRIES, DEFAULT_COUNTRY, phoneOf } from "@/lib/regions";
import { cn } from "@/lib/utils";
import type { Source } from "@/lib/onboarding/source";

/** The screens of sign-up, in order. Until the password, nothing is sent: it's kept on the phone. */
export const ORDER = [
  "welcome",
  "name",
  "phone",
  "email",
  "password",
  "code",
  "business",
  "keeps",
  "farms",
  "plan",
] as const;
type Screen = (typeof ORDER)[number];
const BEFORE_ACCOUNT: Screen[] = ["welcome", "name", "phone", "email", "password"];

const KEEP_ICONS: Record<Keep, React.ReactNode> = {
  broilers: <Drumstick strokeWidth={1.75} />,
  layers: <Egg strokeWidth={1.75} />,
  hatchery: <Bird strokeWidth={1.75} />,
};

/** What's typed before the account exists, kept on this phone so a reload loses nothing (never the password). */
const DRAFT_KEY = "fowlex.signup";
type Draft = { name: string; phone: string; email: string; screen: Screen };
function readDraft(): Partial<Draft> {
  try {
    return JSON.parse(localStorage.getItem(DRAFT_KEY) ?? "{}") as Partial<Draft>;
  } catch {
    return {};
  }
}
function writeDraft(draft: Draft | null) {
  try {
    if (draft) localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    else localStorage.removeItem(DRAFT_KEY);
  } catch {
    // Private browsing: nothing is kept, and nothing breaks.
  }
}

const RESEND_SECONDS = 30;

/** The errors without one field's: it was just changed. */
const without = (errors: Record<string, string>, key: string) =>
  Object.fromEntries(Object.entries(errors).filter(([k]) => k !== key));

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
  const router = useRouter();
  const [view, setView] = React.useState<SignupView | null>(initial);
  const [chosen, setChosen] = React.useState<string | null>(initial?.answers.plan ?? plan ?? null);
  const [paying, setPaying] = React.useState<SignupInterval>(initial?.answers.interval ?? interval ?? "monthly");
  const [screen, setScreen] = React.useState<Screen>(() =>
    initial ? ((ORDER as readonly string[]).includes(initial.step) ? (initial.step as Screen) : "code") : "welcome",
  );
  const [name, setName] = React.useState(initial?.name ?? "");
  const [phone, setPhone] = React.useState(initial?.phone ?? "");
  const [email, setEmail] = React.useState(initial?.email ?? "");
  const [password, setPassword] = React.useState("");
  const [terms, setTerms] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [codeOk, setCodeOk] = React.useState(false);
  const reduced = useReducedMotion();
  const [businessName, setBusinessName] = React.useState(initial?.answers.businessName ?? "");
  const [keeps, setKeeps] = React.useState<Keep[]>(initial?.answers.keeps ?? []);
  const [farms, setFarms] = React.useState<FarmBand | null>(initial?.answers.farms ?? null);
  // The farms they run, as plans are priced: the fewest the answer means.
  const farmCount = farms ? FARMS_IN[farms] : 1;
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [problem, setProblem] = React.useState<React.ReactNode>(null);
  const [busy, setBusy] = React.useState(false);
  const [changingEmail, setChangingEmail] = React.useState(false);
  const [wait, setWait] = React.useState(0);
  const field = React.useRef<HTMLInputElement>(null);

  // Someone new picks up what they'd typed on this phone.
  React.useEffect(() => {
    if (initial) return writeDraft(null);
    const draft = readDraft();
    /* eslint-disable react-hooks/set-state-in-effect -- read once from the phone after hydration */
    if (draft.name) setName(draft.name);
    if (draft.phone) setPhone(draft.phone);
    if (draft.email) setEmail(draft.email);
    if (draft.screen && BEFORE_ACCOUNT.includes(draft.screen)) setScreen(draft.screen);
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initial]);
  React.useEffect(() => {
    if (!view) writeDraft({ name, phone, email, screen });
  }, [view, name, phone, email, screen]);

  // The resend countdown.
  React.useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  const fail = (e: unknown, fieldScreen?: Partial<Record<string, Screen>>) => {
    const error = e as AuthError;
    if (error.field) {
      setErrors({ [error.field]: error.message });
      const back = fieldScreen?.[error.field];
      if (back) setScreen(back);
    } else setProblem(error.message);
  };

  const go = (next: Screen) => {
    setErrors({});
    setProblem(null);
    setScreen(next);
    if (next === "code") setWait(RESEND_SECONDS);
    // Where they are, so another device (or tomorrow) resumes here.
    if (view && !BEFORE_ACCOUNT.includes(next))
      void authRequest("/api/auth/signup", "PATCH", { step: next }).catch(() => undefined);
  };

  const save = async (body: Record<string, unknown>, next: Screen) => {
    setBusy(true);
    try {
      setView(await authRequest<SignupView>("/api/auth/signup", "PATCH", { ...body, step: next }));
      setErrors({});
      setProblem(null);
      setScreen(next);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const index = ORDER.indexOf(screen);
  const previous = (): Screen | null => {
    for (let i = index - 1; i >= 0; i--) {
      const s = ORDER[i];
      // Once the account exists, its own screens are behind them; a confirmed email too.
      if (view && BEFORE_ACCOUNT.includes(s)) return null;
      if (s === "code" && view?.emailConfirmed) continue;
      return s;
    }
    return null;
  };
  const back = previous();

  async function submit() {
    setProblem(null);
    switch (screen) {
      case "welcome":
        return go("name");
      case "name":
        if (name.trim().length < 2) return setErrors({ name: "Enter your full name, like Ada Obi." });
        return go("phone");
      case "phone":
        if (!phoneOf(phone)) return setErrors({ phone: "Enter a phone number with 11 digits, like 0803 123 4567." });
        return go("email");
      case "email": {
        if (!isEmail(email)) return setErrors({ email: "Enter your email, like ada@gmail.com." });
        setBusy(true);
        try {
          await authRequest("/api/auth/signup/email", "POST", { email: email.trim() });
          go("password");
        } catch (e) {
          fail(e);
        } finally {
          setBusy(false);
        }
        return;
      }
      case "password": {
        if (password.length < PASSWORD_MIN) return setErrors({ password: `Use at least ${PASSWORD_MIN} characters.` });
        if (!terms) return setErrors({ terms: "Tick the box to agree, then carry on." });
        setBusy(true);
        try {
          const made = await authRequest<SignupView>("/api/auth/signup", "POST", {
            name: name.trim(),
            phone,
            email: email.trim(),
            password,
            terms,
            plan,
            interval,
            ...(source && { source }),
          });
          writeDraft(null);
          setView(made);
          setPassword("");
          go("code");
        } catch (e) {
          fail(e, { name: "name", phone: "phone", email: "email" });
        } finally {
          setBusy(false);
        }
        return;
      }
      case "code":
        return confirm(code);
      case "business":
        if (businessName.trim().length < 2)
          return setErrors({ businessName: "Enter your business's name, like Sunrise Poultry." });
        return save({ businessName }, "keeps");
      case "keeps":
        if (!keeps.length) return setErrors({ keeps: "Choose at least one." });
        return save({ keeps }, "farms");
      case "farms": {
        if (!farms) return setErrors({ farms: "Choose one." });
        // With plans to choose from, that's next; with none (a new Fowlex), the business is made now.
        if (plans.length) {
          if (!plans.some((p) => p.key === chosen)) setChosen(bestFor(plans, { keeps, farms })?.key ?? null);
          return save({ farms }, "plan");
        }
        setBusy(true);
        try {
          await authRequest("/api/auth/signup", "PATCH", { farms });
          await makeIt(null);
        } catch (e) {
          fail(e);
          setBusy(false);
        }
        return;
      }
      case "plan": {
        const picked = plans.find((p) => p.key === (chosen ?? bestFor(plans, { keeps, farms })?.key));
        if (!picked) return setErrors({ plan: "Choose a plan." });
        setBusy(true);
        try {
          await authRequest("/api/auth/signup", "PATCH", { plan: picked.key, interval: paying });
          await makeIt(picked);
        } catch (e) {
          fail(e);
          setBusy(false);
        }
        return;
      }
    }
  }

  /**
   * Makes the business and signs in to it, then: a free trial goes straight on; a trial that needs
   * a card, or a plan with no trial, goes to Paystack first (and comes back after).
   */
  async function makeIt(picked: PublicPlan | null) {
    const { home } = await authRequest<{ home: string }>("/api/auth/signup/business", "POST");
    const action = picked && actionFor(picked, paying, vat, farmCount);
    if (action?.kind === "card") {
      const { url } = await authRequest<{ url: string }>("/api/billing/card", "POST", { returnTo: home });
      return window.location.assign(url);
    }
    if (action?.kind === "pay") {
      const paid = await authRequest<{ url?: string }>("/api/billing/checkout", "POST", {
        plan: picked!.key,
        interval: paying,
        farms: farmsFor(picked!, farmCount),
        returnTo: home,
      });
      if (paid.url) return window.location.assign(paid.url);
    }
    router.replace(home);
    router.refresh();
  }

  async function confirm(value: string) {
    if (value.length !== 6) return setErrors({ code: "Enter the 6 numbers from the email." });
    setBusy(true);
    try {
      await authRequest("/api/auth/signup/confirm", "POST", { code: value });
      // The boxes turn green and breathe out once, then on: there's nothing left to type here.
      setCodeOk(true);
      setTimeout(
        () => {
          setView((v) => v && { ...v, emailConfirmed: true });
          setCode("");
          setCodeOk(false);
          go("business");
        },
        // Within half a second of the last digit: the move belongs to their typing, so nothing "jumps".
        reduced ? 0 : 420,
      );
    } catch (e) {
      setCode("");
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setProblem(null);
    try {
      await authRequest("/api/auth/signup/code", "POST");
      setWait(RESEND_SECONDS);
      setErrors({});
    } catch (e) {
      fail(e);
    }
  }

  async function changeEmail() {
    if (!isEmail(email)) return setErrors({ email: "Enter your email, like ada@gmail.com." });
    setBusy(true);
    try {
      const sent = await authRequest<{ sentTo: string }>("/api/auth/signup/change-email", "POST", { email });
      setView((v) => v && { ...v, email: sent.sentTo });
      setChangingEmail(false);
      setWait(RESEND_SECONDS);
      setErrors({});
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  const err = (key: string) => errors[key];
  const typed = (key: string, set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => {
    set(e.target.value);
    if (errors[key]) setErrors((now) => without(now, key));
  };
  const dial = COUNTRIES[DEFAULT_COUNTRY].dialCode;

  const body = (() => {
    switch (screen) {
      case "welcome":
        return (
          <Screen
            id={screen}

            icon={
              <span className="mb-2 block space-y-5">
                <span aria-hidden className="relative mx-0 grid size-28 place-items-center">
                  <span className="absolute inset-0 rounded-full bg-[radial-gradient(circle,rgb(var(--comb)/0.16),transparent_70%)]" />
                  <Image
                    src="/brand/fowlex-mark-color.svg"
                    alt=""
                    width={96}
                    height={99}
                    priority
                    className="relative dark:hidden"
                  />
                  <Image
                    src="/brand/fowlex-mark-reverse.svg"
                    alt=""
                    width={96}
                    height={99}
                    priority
                    className="relative hidden dark:block"
                  />
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-semibold text-fg-muted">
                  <Clock className="size-3.5" aria-hidden />
                  About 5 minutes
                </span>
              </span>
            }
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
            <div className="space-y-4">
              <p className="text-[13px] font-semibold uppercase tracking-[0.08em] text-fg-subtle">Have these to hand</p>
              <ul className="divide-y divide-line border-y border-line">
                {[
                  { icon: MapPin, text: "Your farm's name and where it is" },
                  { icon: House, text: "How many houses (pens) it has, and the birds each holds" },
                  { icon: Landmark, text: "Your bank account, if customers will pay you online" },
                ].map(({ icon: Icon, text }) => (
                  <li key={text} className="flex items-center gap-4 py-3.5 text-[16px] leading-6 text-fg">
                    <Icon className="size-5 shrink-0 text-brand-fg" strokeWidth={1.75} aria-hidden />
                    {text}
                  </li>
                ))}
              </ul>
            </div>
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
            <div className="space-y-5">
              <Field id="password" label="Password" error={err("password")}>
                {(a11y) => (
                  <PasswordInput
                    {...a11y}
                    ref={field}
                    value={password}
                    onChange={typed("password", setPassword)}
                    autoComplete="new-password"
                    enterKeyHint="done"
                    className={bigInput}
                  />
                )}
              </Field>
              <p
                className={cn(
                  "flex items-center gap-2 text-[15px] transition-colors",
                  password.length >= PASSWORD_MIN ? "text-success-fg" : "text-fg-muted",
                )}
              >
                <span
                  className={cn(
                    "grid size-5 place-items-center rounded-full border-2 transition-colors",
                    password.length >= PASSWORD_MIN ? "border-success bg-success text-white" : "border-line-strong",
                  )}
                  aria-hidden
                >
                  {password.length >= PASSWORD_MIN && <Check className="size-3" strokeWidth={3.5} />}
                </span>
                At least {PASSWORD_MIN} characters. A short phrase is easy to remember.
              </p>
              <div className="space-y-1.5">
                <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-line p-4 text-[15px] leading-6 text-fg has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand">
                  <input
                    type="checkbox"
                    checked={terms}
                    onChange={(e) => {
                      setTerms(e.target.checked);
                      setErrors((now) => without(now, "terms"));
                    }}
                    aria-invalid={err("terms") ? true : undefined}
                    aria-describedby={err("terms") ? "terms-error" : undefined}
                    className="mt-0.5 size-5 shrink-0 accent-[rgb(var(--brand))]"
                  />
                  <span>
                    I agree to Fowlex&apos;s{" "}
                    <a
                      href={TERMS_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-brand-fg underline"
                    >
                      terms of service
                    </a>{" "}
                    and{" "}
                    <a
                      href={PRIVACY_URL}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-brand-fg underline"
                    >
                      privacy policy
                    </a>
                    .
                  </span>
                </label>
                {err("terms") && (
                  <p id="terms-error" role="alert" className="text-[13px] font-medium text-danger-fg">
                    {err("terms")}
                  </p>
                )}
              </div>
            </div>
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
            <Stagger className="space-y-3" role="radiogroup" aria-label="How many farms">
              {FARM_BANDS.map((b) => (
                <Choice
                  key={b}
                  mark="radio"
                  selected={farms === b}
                  onSelect={() => {
                    setErrors({});
                    setFarms(b);
                  }}
                  title={FARM_BAND_LABELS[b]}
                />
              ))}
            </Stagger>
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
