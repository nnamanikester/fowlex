"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, CircleDashed, Home, ReceiptText, Tag, Warehouse } from "lucide-react";

import { Field } from "@/components/auth";
import { bigInput, DoneMark, OnboardingShell, Screen, TickList } from "@/components/onboarding/flow";
import { Count } from "@/components/simple-flow";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { unitsOf } from "@/lib/inventory/rules";
import { farmKind, OPTIONAL_SCREENS, type SetupScreen, setupOrder } from "@/lib/onboarding/rules";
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
  const order = setupOrder(view.keeps);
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
    } catch (e) {
      fail(e);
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
            <ul className="space-y-2.5">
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
            </ul>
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
