"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { bigInput, DoneMark, OnboardingShell, Screen, TickList } from "@/components/onboarding/flow";
import { BankAccountField } from "@/components/bank-account-field";
import { ChargeSummary } from "@/components/payments/charge-summary";
import { Count } from "@/components/simple-flow";
import { Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import type { SetupView } from "@/lib/onboarding/setup";
import { MAX_SETUP_HOUSES } from "@/lib/onboarding/starter";
import { cn } from "@/lib/utils";

import { BankStep } from "./bank-step";
import { DoneStep } from "./done-step";
import { FarmNameStep } from "./farm-name-step";
import { FarmStateStep } from "./farm-state-step";
import { chargesHint } from "./helpers";
import { HouseYard } from "./house-yard";
import { HousesStep } from "./houses-step";
import { MoneyFlow } from "./money-flow";
import { PaymentsStep } from "./payments-step";
import { PinStep } from "./pin-step";
import { useSetup } from "./use-setup";
import { StockStep } from "./stock-step";
import { TeamStep } from "./team-step";

/**
 * Setting the business up after sign-up (6.3): the first farm (name, state, where), its houses
 * and what each holds, the stock it buys, what it spends on and what it sells at, then done. One
 * question a screen; each saves as it's answered.
 */
export function SetupFlow({ view: initial }: { view: SetupView }) {
  const s = useSetup({ view: initial });
  const {
    view,
    order,
    farmBank,
    setFarmBank,
    invitee,
    screen,
    address,
    setAddress,
    count,
    setCount,
    houses,
    items,
    categories,
    setCategories,
    perBird,
    setPerBird,
    perKg,
    setPerKg,
    setErrors,
    problem,
    busy,
    field,
    area,
    back,
    go,
    skip,
    submit,
    payNow,
    keepsText,
    confirmHint,
    err,
  } = s;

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
            <FarmNameStep s={s} />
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
            <FarmStateStep s={s} />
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
            <HousesStep s={s} />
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
            <StockStep s={s} />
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
            <PaymentsStep s={s} />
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
            <BankStep s={s} />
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
            <PinStep s={s} />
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
            <TeamStep s={s} />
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
            <DoneStep s={s} />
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
