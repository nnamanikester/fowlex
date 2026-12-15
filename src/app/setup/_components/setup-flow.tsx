"use client";

import * as React from "react";
import { ViewTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CircleCheck,
  CircleDashed,
  HandCoins,
  Home,
  MapPin,
  ReceiptText,
  Send,
  Smartphone,
  Tag,
  Warehouse,
} from "lucide-react";

import { Field } from "@/components/auth";
import { bigInput, DoneMark, OnboardingShell, Screen, TickList } from "@/components/onboarding/flow";
import { CountUp, prefersLessMotion, RollingNumber, Stagger } from "@/components/onboarding/motion";
import { BankAccountField } from "@/components/bank-account-field";
import { HomeScreenRow } from "@/components/install/home-screen-row";
import { CodeInput } from "@/components/onboarding/code-input";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { Choice, Count } from "@/components/simple-flow";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { unitsOf } from "@/lib/inventory/rules";
import { formatMoney } from "@/lib/money";
import type { Charges } from "@/lib/money/charges";
import type { BankAccount } from "@/lib/suppliers/rules";
import {
  farmKind,
  OPTIONAL_SCREENS,
  type SetupScreen,
  setupOrder,
  TEAM_CHOICES,
  type TeamChoice,
} from "@/lib/onboarding/rules";
import type { SetupView } from "@/lib/onboarding/setup";
import { DEFAULT_CAPACITY, houseName, MAX_SETUP_HOUSES } from "@/lib/onboarding/starter";
import { cn } from "@/lib/utils";

type HouseRow = { id?: string; name: string; capacity: number };

/** A business name longer than this isn't put in the farm's field: it wouldn't fit. */
const SHORT_NAME = 24;

/** What each optional screen is, for the summary at the end. */
const SUMMARY: Partial<Record<SetupScreen, { icon: typeof Home; done: string; skipped: string }>> = {
  stock: { icon: Warehouse, done: "Stock items added", skipped: "Stock items: skipped" },
  categories: { icon: ReceiptText, done: "Expense categories chosen", skipped: "Expense categories: skipped" },
  prices: { icon: Tag, done: "Your prices saved", skipped: "Prices: skipped" },
};

/**
 * Setting the business up after sign-up (6.3): the first farm (name, state, where), its houses
 * and what each holds, the stock it buys, what it spends on and what it sells at, then done. One
 * question a screen; each saves as it's answered.
 */
export function SetupFlow({ view: initial }: { view: SetupView }) {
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

  const body = (() => {
    if (view.needsPayment && view.pay)
      return (
        <Screen
          id="pay"
          section="Your business"
          title={
            view.pay.kind === "card" ? "Add your card to start the trial" : `Pay for ${view.planName ?? "your plan"}`
          }
          hint={
            view.pay.kind === "card"
              ? "We check it with ₦50 and give it straight back. Your free days start then."
              : "Your plan starts as soon as it's paid. Then we set up your farm together."
          }
          primary={{ label: view.pay.kind === "card" ? "Add my card" : "Pay now", loading: busy }}
          onSubmit={payNow}
          error={problem}
          below="Paid already? It can take a minute to show. Refresh this page."
        />
      );
    switch (screen) {
      case "farm-name":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="What's your farm called?"
            hint="The place your birds are. If you have one farm, your business name is fine."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            focus={field}
            error={problem}
          >
            <Field id="name" label="Farm name" error={err("name")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  ref={field}
                  value={farmName}
                  onChange={(e) => setFarmName(e.target.value)}
                  autoCapitalize="words"
                  maxLength={60}
                  className={bigInput}
                />
              )}
            </Field>
            {suggestion && farmName !== suggestion && (
              <div className="mt-4 space-y-2">
                <p className="text-sm text-fg-muted">Or use your business name:</p>
                <button
                  type="button"
                  onClick={() => {
                    setFarmName(suggestion.slice(0, 60));
                    setErrors({});
                  }}
                  className="focus-ring inline-flex max-w-full items-center rounded-2xl border border-line-strong bg-surface px-4 py-2.5 text-left text-[15px] font-semibold text-fg transition-colors hover:bg-brand-subtle"
                >
                  <span className="[overflow-wrap:anywhere]">{suggestion}</span>
                </button>
              </div>
            )}
          </Screen>
        );
      case "farm-state":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title={`Which state is ${view.farm?.name ?? "the farm"} in?`}
            hint="Tap the box and type a few letters to find it."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            error={problem}
          >
            <Field id="state" label="State" error={err("state")}>
              {(a11y) => (
                <Select
                  {...a11y}
                  value={state}
                  placeholder="Choose the state"
                  onChange={(e) => {
                    setState(e.target.value);
                    setErrors({});
                  }}
                  className={bigInput}
                >
                  {view.states.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {/* The pin drops onto the state they chose, gently: their farm has a place. */}
            <div aria-hidden className="mt-6 flex min-h-16 items-center gap-3">
              {state && (
                <>
                  <span
                    key={state}
                    className="ob-drop grid size-12 place-items-center rounded-full bg-comb-subtle text-comb dark:bg-comb/15"
                  >
                    <MapPin className="size-6" strokeWidth={1.8} />
                  </span>
                  <span key={`${state}-name`} className="ob-item text-lg font-semibold text-fg-heading">
                    {state}
                  </span>
                </>
              )}
            </div>
          </Screen>
        );
      case "farm-address":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="Where is it?"
            hint="The address or a landmark near it, so your team and buyers can find it. You can leave this empty."
            primary={{ label: address.trim() ? "Continue" : "Leave it empty", loading: busy }}
            onSubmit={submit}
            error={err("address") ?? problem}
            focus={area}
          >
            <Field id="address" label="Address or landmark (optional)">
              {(a11y) => (
                <Textarea
                  {...a11y}
                  ref={area}
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  autoComplete="street-address"
                  maxLength={200}
                  rows={3}
                  className="rounded-xl px-4 py-3 text-[18px] sm:text-[18px]"
                />
              )}
            </Field>
          </Screen>
        );
      case "houses-count":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="How many houses (pens) are on this farm?"
            hint="A house is one building where birds live. Count the ones you use."
            primary={{ label: "Continue" }}
            onSubmit={submit}
          >
            <Count
              id="count"
              label="Houses"
              unit="house"
              value={count}
              onChange={(n) => setCount(Math.min(MAX_SETUP_HOUSES, Math.max(1, n)))}
              min={1}
              max={MAX_SETUP_HOUSES}
            />
            <HouseYard count={count} />
          </Screen>
        );
      case "houses":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title={houses.length === 1 ? "Name your house" : "Name your houses"}
            hint="And how many birds each can hold. A guess is fine: you can change it any time."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            error={err("houses") ?? problem}
          >
            <ol className="space-y-3">
              {houses.map((h, i) => (
                <li key={h.id ?? i} className="space-y-3 rounded-2xl border border-line p-4">
                  <Field id={`house-${i}`} label={`House ${i + 1}: name`} error={err(`houses.${i}.name`)}>
                    {(a11y) => (
                      <Input
                        {...a11y}
                        value={h.name}
                        onChange={(e) =>
                          setHouses((rows) => rows.map((r, j) => (j === i ? { ...r, name: e.target.value } : r)))
                        }
                        maxLength={40}
                        className={bigInput}
                      />
                    )}
                  </Field>
                  <Field id={`capacity-${i}`} label="Birds it holds" error={err(`houses.${i}.capacity`)}>
                    {(a11y) => (
                      <Input
                        {...a11y}
                        value={h.capacity ? h.capacity.toLocaleString("en-NG") : ""}
                        onChange={(e) => {
                          const n = Number(e.target.value.replace(/\D/g, "").slice(0, 7));
                          setHouses((rows) => rows.map((r, j) => (j === i ? { ...r, capacity: n } : r)));
                        }}
                        inputMode="numeric"
                        className={cn(bigInput, "num")}
                      />
                    )}
                  </Field>
                </li>
              ))}
            </ol>
          </Screen>
        );
      case "stock":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="What do you buy for the farm?"
            hint={`We've ticked what most ${keepsText} farms buy. Untick what you don't use; add more later.`}
            primary={{
              label: items.length ? `Add ${items.length} item${items.length === 1 ? "" : "s"}` : "Continue",
              loading: busy,
            }}
            onSubmit={submit}
            skip={skip}
            error={problem}
          >
            {/* The store fills as things are ticked: the count rolls, the shelf icon nods. */}
            <p
              aria-hidden
              className="mb-4 flex items-center gap-3 rounded-2xl bg-brand-subtle/60 px-4 py-3 text-[15px] text-fg"
            >
              <span
                key={items.length}
                className="ob-pop grid size-9 place-items-center rounded-xl bg-surface text-brand-fg"
              >
                <Warehouse className="size-5" strokeWidth={1.7} />
              </span>
              <span>
                <RollingNumber value={items.length} className="font-bold" /> {items.length === 1 ? "item" : "items"}{" "}
                going into your store
              </span>
            </p>
            <TickList
              label="Stock items"
              items={view.items.map((i) => ({
                key: i.name,
                title: i.name,
                detail: `Counted in ${unitsOf(i.unit as Parameters<typeof unitsOf>[0])}`,
                locked: i.added ? "Added" : undefined,
              }))}
              ticked={items}
              onChange={setItems}
            />
          </Screen>
        );
      case "categories":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="What do you spend money on?"
            hint="These sort your expenses. Untick what you never pay for; add your own later."
            primary={{ label: "Use these", loading: busy }}
            onSubmit={submit}
            skip={skip}
            error={err("categories") ?? problem}
          >
            <TickList
              label="Expense categories"
              items={view.categories.map((c) => ({ key: c.key, title: c.name }))}
              ticked={categories}
              onChange={(next) => {
                setErrors({});
                setCategories(next);
              }}
            />
          </Screen>
        );
      case "prices":
        return (
          <Screen
            id={screen}
            section="Your farm"
            title="What do you sell your birds at?"
            hint="Your usual price. Sales and invoices start from it, and you can change it on each sale."
            primary={{ label: "Save prices", loading: busy }}
            onSubmit={submit}
            skip={skip}
            error={err("prices") ?? problem}
          >
            <div className="space-y-5">
              <Field id="perBird" label="Price for one bird" hint="Leave empty if you only sell by weight.">
                {(a11y) => (
                  <MoneyInput {...a11y} group value={perBird} onChange={setPerBird} className={cn(bigInput, "pl-9")} />
                )}
              </Field>
              <Field id="perKg" label="Price per kg" hint="Leave empty if you only sell by the bird.">
                {(a11y) => (
                  <MoneyInput {...a11y} group value={perKg} onChange={setPerKg} className={cn(bigInput, "pl-9")} />
                )}
              </Field>
            </div>
          </Screen>
        );
      case "payments":
        return (
          <Screen
            id={screen}
            section="Getting paid"
            title="How do customers pay you?"
            hint="You can change this any time in Settings."
            primary={{ label: "Continue", loading: busy }}
            onSubmit={submit}
            error={err("choice") ?? problem}
          >
            <Stagger className="space-y-3" role="radiogroup" aria-label="How customers pay">
              <Choice
                mark="radio"
                selected={choice === "online"}
                onSelect={() => {
                  setErrors({});
                  setChoice("online");
                }}
                icon={<Smartphone strokeWidth={1.75} />}
                title="Online, through Fowlex"
                detail="Customers pay by card or transfer from their invoice. The money lands in your Fowlex wallet; you withdraw it to your bank."
                disabledReason={
                  view.payments.onlineAllowed
                    ? undefined
                    : `Not in ${view.planName ?? "your plan"}${view.payments.onlineIn ? `: ${view.payments.onlineIn} has it` : ""}. You can add it later.`
                }
              />
              <Choice
                mark="radio"
                selected={choice === "manual"}
                onSelect={() => {
                  setErrors({});
                  setChoice("manual");
                }}
                icon={<HandCoins strokeWidth={1.75} />}
                title="I'll record payments myself for now"
                detail="Cash, transfer to your own account, or POS. You mark invoices paid."
              />
            </Stagger>
          </Screen>
        );
      case "bank":
        return (
          <Screen
            id={screen}
            section="Getting paid"
            title={view.emailConfirmed ? "Which bank account should your money go to?" : "First, confirm your email"}
            hint={
              view.emailConfirmed ? (
                "When you withdraw from your wallet, it goes here. It must be your business's or your own account."
              ) : (
                <>
                  Money only moves for a confirmed email. Type the 6-digit code we sent to{" "}
                  <strong className="font-semibold text-fg [overflow-wrap:anywhere]">{view.email}</strong>.
                </>
              )
            }
            primary={{
              label: view.payments.bank ? "Continue" : view.emailConfirmed ? "Use this account" : "Confirm",
              loading: busy,
            }}
            onSubmit={submit}
            skip={skip}
            error={problem}
          >
            {view.payments.bank ? (
              <Saved title="Withdrawals go to" text={view.payments.bank} />
            ) : view.emailConfirmed ? (
              <BankAccountField
                own
                value={bank}
                onChange={(a) => {
                  setErrors({});
                  setBank(a);
                }}
                error={err("bank") ?? err("accountNumber")}
              />
            ) : (
              confirmBlock
            )}
          </Screen>
        );
      case "pin":
        return (
          <Screen
            id={screen}
            section="Getting paid"
            title="Make a withdrawal PIN"
            hint="Six numbers you'll type each time money leaves your wallet. Don't use your birthday or 123456."
            primary={{ label: view.payments.pinSet ? "Continue" : "Save my PIN", loading: busy }}
            onSubmit={submit}
            skip={skip}
            error={problem}
          >
            {view.payments.pinSet ? (
              <Saved title="Your PIN" text="Set. Change it from the wallet any time." />
            ) : (
              <div className="space-y-5">
                <Field id="pin" label="PIN" error={err("pin")}>
                  {(a11y) => (
                    <CodeInput
                      id={a11y.id}
                      label="Your new PIN"
                      secret
                      value={pin}
                      onChange={(v) => {
                        setPin(v);
                        setErrors({});
                      }}
                      invalid={!!err("pin")}
                      describedBy={a11y["aria-describedby"]}
                    />
                  )}
                </Field>
                <Field id="again" label="Type it again" error={err("again")}>
                  {(a11y) => (
                    <CodeInput
                      id={a11y.id}
                      label="Your new PIN again"
                      secret
                      value={again}
                      onChange={(v) => {
                        setAgain(v);
                        setErrors({});
                      }}
                      invalid={!!err("again")}
                      describedBy={a11y["aria-describedby"]}
                    />
                  )}
                </Field>
              </div>
            )}
          </Screen>
        );
      case "charges":
        return (
          <Screen
            id={screen}
            section="Getting paid"
            title="What it costs"
            hint={chargesHint(view.payments.example)}
            primary={{ label: "Got it" }}
            onSubmit={submit}
          >
            <div className="space-y-3">
              <MoneyFlow charges={view.payments.example} />
              <p className="text-sm font-semibold text-fg-muted">A customer pays an invoice of ₦100,000</p>
              <ChargeSummary charges={view.payments.example} audience="business" businessName={view.businessName} />
              <p className="text-[15px] leading-6 text-fg-muted">
                Withdrawing to your bank has a small transfer fee. Every charge is shown before you confirm, never
                after.
              </p>
            </div>
          </Screen>
        );
      case "farm-bank":
        return (
          <Screen
            id={screen}
            section="Getting paid"
            title="Where should customers send money?"
            hint="Your bank account goes on your invoices, so customers know where to pay. You can add it later."
            primary={{ label: farmBank ? "Put it on my invoices" : "Continue", loading: busy }}
            onSubmit={submit}
            skip={skip}
            error={err("accountNumber") ?? problem}
          >
            <BankAccountField own value={farmBank} onChange={setFarmBank} />
          </Screen>
        );
      case "team": {
        const sentTo = view.team.invites;
        return (
          <Screen
            id={screen}
            section="Your team"
            title={view.emailConfirmed ? "Who else works with you?" : "First, confirm your email"}
            hint={
              view.emailConfirmed
                ? "Invite them by email. Each gets a link to set a password and sees only what their work needs."
                : confirmHint("Before you bring anyone in, we check this email is yours.")
            }
            primary={{
              label: !view.emailConfirmed ? "Confirm" : sentTo.length && !invitee.trim() ? "Continue" : "Send invite",
              loading: busy,
              savedLabel: "Invite sent",
            }}
            onSubmit={submit}
            skip={sentTo.length ? null : skip}
            error={err("email") ?? err("farms") ?? problem}
          >
            {!view.emailConfirmed ? (
              confirmBlock
            ) : (
              <div className="space-y-6">
                {sentTo.length > 0 && (
                  <ul className="space-y-2" aria-label="Invited">
                    {sentTo.map((i) => (
                      <li
                        key={i.email}
                        className="ob-fly flex items-center gap-3 rounded-xl bg-success-subtle/60 px-4 py-3"
                      >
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
          </Screen>
        );
      }
      case "done":
        return (
          <Screen
            id={screen}
            icon={<DoneMark />}
            title={`${view.farm?.name ?? "Your farm"} is ready`}
            hint="Here's what's set up. Anything you skipped waits for you on the Overview."
            primary={{ label: "Open my farm", loading: busy }}
            onSubmit={submit}
            error={problem}
          >
            {/* The summary becomes the getting-started card on the Overview: one thing, moving. */}
            {/* On a phone: the app on the home screen, above the fold, arriving after the title. */}
            <HomeScreenRow className="mb-5" style={{ "--ob-i": 3 } as React.CSSProperties} />
            <ViewTransition name="farm-ready" share="morph" default="none">
              <ul className="ob-assemble space-y-2.5">
                <Summary
                  done
                  icon={Warehouse}
                  text={`${view.farm?.name}${view.farm?.state ? `, ${view.farm.state}` : ""}`}
                />
                <Summary
                  done
                  icon={Home}
                  text={`${view.houses.length} house${view.houses.length === 1 ? "" : "s"}, ${view.houses
                    .reduce((n, h) => n + h.capacity, 0)
                    .toLocaleString("en-NG")} birds in all`}
                />
                {order
                  .filter((s) => SUMMARY[s])
                  .map((s) => {
                    const skipped = view.skipped.includes(s);
                    return (
                      <Summary
                        key={s}
                        done={!skipped}
                        icon={SUMMARY[s]!.icon}
                        text={skipped ? SUMMARY[s]!.skipped : SUMMARY[s]!.done}
                      />
                    );
                  })}
                {choice === "online" ? (
                  <Summary
                    done={!!view.payments.bank && view.payments.pinSet}
                    icon={Smartphone}
                    text={
                      view.payments.bank && view.payments.pinSet
                        ? "Online payments, into your wallet"
                        : "Online payments: bank account or PIN still to add"
                    }
                  />
                ) : (
                  <Summary done icon={HandCoins} text="You record payments yourself" />
                )}
                <Summary
                  done={view.team.invites.length > 0}
                  icon={Send}
                  text={
                    view.team.invites.length
                      ? `${view.team.invites.length} ${view.team.invites.length === 1 ? "person" : "people"} invited`
                      : "Your team: skipped"
                  }
                />
              </ul>
            </ViewTransition>
          </Screen>
        );
    }
  })();

  return (
    <OnboardingShell
      onBack={back && screen !== "done" && !(view.needsPayment && view.pay) ? () => go(back) : null}
      screen={view.needsPayment && view.pay ? "plan" : screen}
      order={order}
    >
      {body}
    </OnboardingShell>
  );
}

/**
 * The money moving from the customer to you: what they pay counts up, a line carries it across,
 * and what you get counts up after it. The figures are the charges' own (chargesFor).
 */
function MoneyFlow({ charges }: { charges: Charges }) {
  const money = (minor: number) => formatMoney(minor, charges.currency).replace(/\.00$/, "");
  return (
    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 rounded-2xl border border-line bg-surface-subtle/60 p-4">
      <div className="ob-item min-w-0" style={{ "--ob-i": 4 } as React.CSSProperties}>
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">Customer pays</p>
        <p className="text-lg font-bold text-fg-heading">
          <CountUp to={charges.total} format={money} />
        </p>
      </div>
      <span aria-hidden className="relative h-0.5 w-10 overflow-hidden rounded-full bg-line">
        <span className="ob-flow absolute inset-y-0 left-0 w-full rounded-full bg-brand" />
      </span>
      <div className="ob-item min-w-0 text-right" style={{ "--ob-i": 6 } as React.CSSProperties}>
        <p className="text-xs font-semibold uppercase tracking-wide text-fg-subtle">You get</p>
        <p className="text-lg font-bold text-success-fg">
          <CountUp to={charges.net} format={money} durationMs={1100} />
        </p>
      </div>
    </div>
  );
}

/** Houses drawn on the yard, at most this many; more show as "+N". */
const YARD = 12;

/**
 * The farm's houses, built on screen as the count goes up: each new one settles in with a small
 * spring, the number above rolls. Only paint: the count is the field above.
 */
function HouseYard({ count }: { count: number }) {
  const shown = Math.min(count, YARD);
  return (
    <div aria-hidden className="mt-6 rounded-2xl border border-line bg-surface-subtle/60 p-4">
      <p className="mb-3 text-sm font-semibold text-fg-muted">
        <RollingNumber value={count} /> {count === 1 ? "house" : "houses"} on your farm
      </p>
      <div className="flex min-h-12 flex-wrap items-end gap-2">
        {Array.from({ length: shown }, (_, i) => (
          <span
            key={i}
            className="ob-pop grid size-11 place-items-center rounded-xl bg-surface text-brand-fg shadow-card"
          >
            <Home className="size-6" strokeWidth={1.7} />
          </span>
        ))}
        {count > YARD && (
          <span
            key="more"
            className="ob-pop grid h-11 place-items-center rounded-xl px-3 text-sm font-semibold text-fg-muted"
          >
            +{count - YARD}
          </span>
        )}
      </div>
    </div>
  );
}

/** Something set already (going back): shown, not asked again. */
function Saved({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl bg-success-subtle/60 p-5">
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-success-fg" aria-hidden />
      <p className="text-[15px] leading-6">
        <span className="block font-semibold text-fg">{title}</span>
        <span className="text-fg-muted [overflow-wrap:anywhere]">{text}</span>
      </p>
    </div>
  );
}

/** The charges in one plain sentence, the same numbers as the summary under it. */
function chargesHint(c: Charges) {
  const money = (minor: number) => formatMoney(minor, c.currency).replace(/\.00$/, "");
  const fee = c.paystackFee;
  return c.feePaidBy === "customer"
    ? `Customers pay Paystack's small fee on top (${money(fee)} on ₦100,000). You get ${money(c.net)}${c.fowlexCharge ? `, after Fowlex's ${money(c.fowlexCharge)}` : ""}.`
    : `Paystack keeps a small fee (${money(fee)} on ₦100,000)${c.fowlexCharge ? ` and Fowlex ${money(c.fowlexCharge)}` : ""}. You get ${money(c.net)}.`;
}

function Summary({ done, icon: Icon, text }: { done: boolean; icon: typeof Home; text: string }) {
  return (
    <li
      className={cn(
        "flex items-center gap-3 rounded-xl px-4 py-3 text-[15px]",
        done ? "bg-success-subtle/60 text-fg" : "bg-surface-subtle text-fg-muted",
      )}
    >
      <Icon className="size-5 shrink-0 text-fg-muted" aria-hidden />
      <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{text}</span>
      {done ? (
        <CircleCheck className="size-5 shrink-0 text-success-fg" aria-label="Done" />
      ) : (
        <CircleDashed className="size-5 shrink-0 text-fg-subtle" aria-label="Skipped" />
      )}
    </li>
  );
}
