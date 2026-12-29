"use client";

import * as React from "react";
import { Field } from "@/components/auth";
import { bigInput } from "@/components/onboarding/flow";
import { Input } from "@/components/ui/input";

import { type Setup } from "./use-setup";

/** Setup's "farm-name" screen: what it asks. */
export function FarmNameStep({ s }: { s: Setup }) {
  const { suggestion, farmName, setFarmName, setErrors, field, err } = s;
  return (
    <>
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
    </>
  );
}
