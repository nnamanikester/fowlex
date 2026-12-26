"use client";

import * as React from "react";
import { BankAccountField } from "@/components/bank-account-field";

import { Saved } from "./saved";
import { type Setup } from "./use-setup";

/** Setup's "bank" screen: what it asks. */
export function BankStep({ s }: { s: Setup }) {
  const { view, bank, setBank, setErrors, confirmBlock, err } = s;
  return (
    <>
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
    </>
  );
}
