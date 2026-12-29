"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Field } from "@/components/auth";
import { prefersLessMotion } from "@/components/onboarding/motion";
import { CodeInput } from "@/components/onboarding/code-input";
import { type AuthError, authRequest } from "@/lib/auth/client";
import type { BankAccount } from "@/lib/suppliers/rules";
import { farmKind, OPTIONAL_SCREENS, type SetupScreen, setupOrder, type TeamChoice } from "@/lib/onboarding/rules";
import type { SetupView } from "@/lib/onboarding/setup";
import { DEFAULT_CAPACITY, houseName } from "@/lib/onboarding/starter";

import { type HouseRow, SHORT_NAME } from "./helpers";
/** Setup's state and what each answer does: where they are, what they've answered, and saving it. */
export function useSetup({ view: initial }: { view: SetupView }) {
  const router = useRouter();
  const [view, setView] = React.useState(initial);
  const [choice, setChoice] = React.useState<"online" | "manual" | null>(initial.payments.choice);
  const order = setupOrder(view.keeps, choice);
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  const [farmBank, setFarmBank] = React.useState<BankAccount | null>(
    initial.payments.farmBank.accountNumber ? { bankCode: "", ...initial.payments.farmBank } : null,
  );
  const [pin, setPin] = React.useState("");
  const [again, setAgain] = React.useState("");
  const [code, setCode] = React.useState("");
  const [sent, setSent] = React.useState(false);
  const [invitee, setInvitee] = React.useState("");
  const [role, setRole] = React.useState<TeamChoice>("staff");
  const [screen, setScreen] = React.useState<SetupScreen>(order.includes(initial.step) ? initial.step : "farm-name");
  // The business name to start from, when it fits the field; a long one is offered as a suggestion instead.
  const suggestion = initial.businessName.length > SHORT_NAME ? initial.businessName : null;
  const [farmName, setFarmName] = React.useState(initial.farm?.name ?? (suggestion ? "" : initial.businessName));
  const [state, setState] = React.useState(initial.farm?.state ?? "");
  const [address, setAddress] = React.useState(initial.farm?.address ?? "");
  const [count, setCount] = React.useState(Math.max(1, initial.houses.length));
  const [houses, setHouses] = React.useState<HouseRow[]>(
    initial.houses.length ? initial.houses : [{ name: houseName(0), capacity: DEFAULT_CAPACITY }],
  );
  const [items, setItems] = React.useState(() =>
    initial.items.some((i) => i.added)
      ? initial.items.filter((i) => i.added).map((i) => i.name)
      : initial.items.map((i) => i.name),
  );
  const [categories, setCategories] = React.useState(initial.categories.filter((c) => c.on).map((c) => c.key));
  const [perBird, setPerBird] = React.useState<number | null>(initial.prices.perBird);
  const [perKg, setPerKg] = React.useState<number | null>(initial.prices.perKg);
  const [errors, setErrors] = React.useState<Record<string, string>>({});
  const [problem, setProblem] = React.useState<React.ReactNode>(null);
  const [busy, setBusy] = React.useState(false);
  const field = React.useRef<HTMLInputElement>(null);
  const area = React.useRef<HTMLTextAreaElement>(null);

  // Back from Paystack with a reference: checked once, then the page reads the business again.
  React.useEffect(() => {
    const reference = new URLSearchParams(window.location.search).get("reference");
    if (!reference) return;
    window.history.replaceState(null, "", "/setup");
    authRequest("/api/billing/verify", "POST", { reference })
      .then(() => router.refresh())
      .catch(() => undefined);
  }, [router]);
  // The page read the business again (paid): its view follows.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  React.useEffect(() => setView(initial), [initial]);

  const index = order.indexOf(screen);
  const nextOf = (s: SetupScreen) => order[order.indexOf(s) + 1] ?? "done";
  const back = index > 0 ? order[index - 1] : null;

  const fail = (e: unknown) => {
    const error = e as AuthError;
    if (error.field) setErrors({ [error.field]: error.message });
    else setProblem(error.message);
  };

  /** Sends one screen's answer, and on to the next screen when it's saved. */
  async function send(what: string, body: Record<string, unknown>, next = nextOf(screen)) {
    setBusy(true);
    setProblem(null);
    setErrors({});
    try {
      const { view: fresh } = await authRequest<{ view: SetupView }>(`/api/setup/${what}`, "POST", { ...body, next });
      setView(fresh);
      if (what === "houses") setHouses(fresh.houses);
      setScreen(next);
      return true;
    } catch (e) {
      fail(e);
      return false;
    } finally {
      setBusy(false);
    }
  }

  const go = (to: SetupScreen) => {
    setErrors({});
    setProblem(null);
    setScreen(to);
    void authRequest("/api/setup/step", "POST", { next: to }).catch(() => undefined);
  };
  const skip = OPTIONAL_SCREENS.includes(screen)
    ? { onSkip: () => void send("skip", { screen }, nextOf(screen)) }
    : null;

  const farm = { name: farmName, state, address };
  async function submit() {
    switch (screen) {
      case "farm-name":
        if (farmName.trim().length < 2) return setErrors({ name: "Give the farm a name, like Ikorodu farm." });
        return send("farm", farm);
      case "farm-state":
        if (!state) return setErrors({ state: "Choose the state." });
        return send("farm", farm);
      case "farm-address":
        return send("farm", farm);
      case "houses-count": {
        // As many rows as houses: the ones there keep what was typed, new ones are named for you.
        setHouses((rows) =>
          Array.from({ length: count }, (_, i) => rows[i] ?? { name: houseName(i), capacity: DEFAULT_CAPACITY }),
        );
        return go("houses");
      }
      case "houses":
        return send("houses", { houses });
      case "stock":
        if (!items.length) return send("skip", { screen }, nextOf(screen));
        return send("stock", { items });
      case "categories":
        if (!categories.length) return setErrors({ categories: "Keep at least one, or skip this for now." });
        return send("categories", { categories });
      case "prices":
        if (!perBird && !perKg) return setErrors({ prices: "Enter a price, or skip this for now." });
        return send("prices", { perBird, perKg });
      case "payments":
        if (!choice) return setErrors({ choice: "Choose one." });
        // The next screen is the choice's own: its order isn't known until it's made.
        return send("payments", { choice }, choice === "online" ? "bank" : "farm-bank");
      case "bank":
        if (view.payments.bank) return go("pin");
        if (!view.emailConfirmed) return confirmEmail();
        if (!bank) return setErrors({ bank: "Choose your bank and enter the 10-digit account number." });
        return send("bank", { accountNumber: bank.accountNumber, bankCode: bank.bankCode });
      case "pin":
        if (view.payments.pinSet) return go("charges");
        if (!/^\d{6}$/.test(pin)) return setErrors({ pin: "Enter 6 numbers." });
        if (again !== pin) return setErrors({ again: "The two PINs don't match. Type it again." });
        return send("pin", { pin, again });
      case "charges":
        return go(nextOf(screen));
      case "farm-bank":
        if (!farmBank) return send("skip", { screen }, nextOf(screen));
        return send("farm-bank", {
          bankName: farmBank.bankName,
          accountNumber: farmBank.accountNumber,
          accountName: farmBank.accountName,
        });
      case "team":
        if (!view.emailConfirmed) return confirmEmail();
        if (invitee.trim()) {
          // Sent, and the screen stays for the next person.
          if (await send("invite", { email: invitee.trim(), role }, "team")) {
            setInvitee("");
            // Up to the team row, so they see the person they just invited arrive in it.
            document.scrollingElement?.scrollTo?.({ top: 0, behavior: prefersLessMotion() ? "auto" : "smooth" });
          }
          return;
        }
        if (!view.team.invites.length) return setErrors({ email: "Enter their email, or skip this for now." });
        return go(nextOf(screen));
      case "done": {
        setBusy(true);
        try {
          await authRequest("/api/setup/finish", "POST");
          router.replace("/");
          router.refresh();
        } catch (e) {
          fail(e);
          setBusy(false);
        }
        return;
      }
    }
  }

  /** The code from the confirmation email, typed here: money waits for a confirmed email. */
  async function confirmEmail(value = code) {
    if (value.length !== 6) return setErrors({ code: "Enter the 6 numbers from the email." });
    setBusy(true);
    try {
      await authRequest("/api/auth/signup/confirm", "POST", { code: value });
      setView((v) => ({ ...v, emailConfirmed: true }));
      setErrors({});
    } catch (e) {
      setCode("");
      fail(e);
    } finally {
      setBusy(false);
    }
  }

  async function sendCode() {
    setProblem(null);
    try {
      await authRequest("/api/auth/signup/code", "POST");
      setSent(true);
    } catch (e) {
      fail(e);
    }
  }

  async function payNow() {
    if (!view.pay) return;
    setBusy(true);
    try {
      const { url } = await authRequest<{ url?: string }>(
        view.pay.kind === "card" ? "/api/billing/card" : "/api/billing/checkout",
        "POST",
        view.pay.kind === "card" ? { returnTo: "/setup" } : { ...view.pay, returnTo: "/setup" },
      );
      if (url) window.location.assign(url);
      else router.refresh();
    } catch (e) {
      fail(e);
      setBusy(false);
    }
  }

  const keepsText = farmKind(view.keeps);

  /** The code from the confirmation email, asked for where something needs a confirmed email. */
  const confirmBlock = (
    <div className="space-y-4">
      <Field id="code" label="Code" error={errors.code}>
        {(a11y) => (
          <CodeInput
            id={a11y.id}
            value={code}
            onChange={(v) => {
              setCode(v);
              setErrors({});
            }}
            onComplete={(v) => void confirmEmail(v)}
            invalid={!!errors.code}
            describedBy={a11y["aria-describedby"]}
            disabled={busy}
          />
        )}
      </Field>
      <button
        type="button"
        onClick={sendCode}
        className="focus-ring min-h-11 rounded-lg text-[15px] font-semibold text-brand-fg"
      >
        Send me a new code
      </button>
      {sent && (
        <p role="status" className="text-[15px] text-success-fg">
          A new code is on its way to {view.email}.
        </p>
      )}
    </div>
  );
  const confirmHint = (why: string) => (
    <>
      {why} Type the 6-digit code we sent to{" "}
      <strong className="font-semibold text-fg [overflow-wrap:anywhere]">{view.email}</strong>.
    </>
  );
  const err = (k: string) => errors[k];

  return {
    router,
    view,
    setView,
    choice,
    setChoice,
    order,
    bank,
    setBank,
    farmBank,
    setFarmBank,
    pin,
    setPin,
    again,
    setAgain,
    code,
    setCode,
    sent,
    setSent,
    invitee,
    setInvitee,
    role,
    setRole,
    screen,
    setScreen,
    suggestion,
    farmName,
    setFarmName,
    state,
    setState,
    address,
    setAddress,
    count,
    setCount,
    houses,
    setHouses,
    items,
    setItems,
    categories,
    setCategories,
    perBird,
    setPerBird,
    perKg,
    setPerKg,
    errors,
    setErrors,
    problem,
    setProblem,
    busy,
    setBusy,
    field,
    area,
    index,
    nextOf,
    back,
    fail,
    send,
    go,
    skip,
    farm,
    submit,
    confirmEmail,
    sendCode,
    payNow,
    keepsText,
    confirmBlock,
    confirmHint,
    err,
  };
}

export type Setup = ReturnType<typeof useSetup>;
