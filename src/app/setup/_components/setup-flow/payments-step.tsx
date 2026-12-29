"use client";

import * as React from "react";
import { HandCoins, Smartphone } from "lucide-react";
import { Stagger } from "@/components/onboarding/motion";
import { Choice } from "@/components/simple-flow";
import { type Setup } from "./use-setup";

/** Setup's "payments" screen: what it asks. */
export function PaymentsStep({ s }: { s: Setup }) {
  const { view, choice, setChoice, setErrors } = s;
  return (
    <>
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
    </>
  );
}
