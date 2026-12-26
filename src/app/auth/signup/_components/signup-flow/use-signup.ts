"use client";

import * as React from "react";
import { useRouter } from "next/navigation";

import { useReducedMotion } from "@/components/onboarding/motion";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { PASSWORD_MIN } from "@/lib/auth/password";
import type { PriceSettings } from "@/lib/billing/price";
import { actionFor, bestFor, farmsFor } from "@/lib/onboarding/plans";
import { type FarmBand, FARMS_IN, isEmail, type Keep, type SignupInterval } from "@/lib/onboarding/rules";
import type { SignupView } from "@/lib/onboarding/signup";
import type { Source } from "@/lib/onboarding/source";
import type { PublicPlan } from "@/lib/plans/service";
import { COUNTRIES, DEFAULT_COUNTRY, phoneOf } from "@/lib/regions";

import { BEFORE_ACCOUNT, ORDER, readDraft, RESEND_SECONDS, type Screen, without, writeDraft } from "./helpers";

/** Sign-up's state and what each answer does: where they are, what they've typed, and saving it. */
export function useSignup({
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

  return {
    router,
    view,
    setView,
    chosen,
    setChosen,
    paying,
    setPaying,
    screen,
    setScreen,
    name,
    setName,
    phone,
    setPhone,
    email,
    setEmail,
    password,
    setPassword,
    terms,
    setTerms,
    code,
    setCode,
    codeOk,
    setCodeOk,
    reduced,
    businessName,
    setBusinessName,
    keeps,
    setKeeps,
    farms,
    setFarms,
    farmCount,
    errors,
    setErrors,
    problem,
    setProblem,
    busy,
    setBusy,
    changingEmail,
    setChangingEmail,
    wait,
    setWait,
    field,
    fail,
    go,
    save,
    index,
    previous,
    back,
    submit,
    makeIt,
    confirm,
    resend,
    changeEmail,
    err,
    typed,
    dial,
  };
}
export type Signup = ReturnType<typeof useSignup>;
