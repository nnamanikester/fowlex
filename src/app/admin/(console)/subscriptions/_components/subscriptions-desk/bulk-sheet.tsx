"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { done } from "@/components/kit/notify";
import { Input } from "@/components/ui/input";
import { authRequest } from "@/lib/auth/client";
import type { DeskRow } from "@/lib/billing/desk";
import { counted } from "@/lib/words";

import { isAre, onTrial, renews } from "./bulk-words";

/**
 * Extend trials or move next charges for the ticked rows that can take it, each audited with the
 * reason; it leads with how many change, and says the rest are left as they are.
 */
export function BulkSheet({
  action,
  rows,
  onClose,
  onDone,
}: {
  action: "extend_trial" | "move_charge";
  rows: DeskRow[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [days, setDays] = React.useState("7");
  const [date, setDate] = React.useState("");
  const [skipped, setSkipped] = React.useState<{ business: string; why: string }[] | null>(null);
  const extend = action === "extend_trial";
  const changing = rows.filter(extend ? onTrial : renews);
  const left = rows.length - changing.length;
  return (
    <ConfirmSheet
      open
      onClose={skipped ? onDone : onClose}
      title={extend ? `Extend ${counted(changing.length, "trial")}` : `Move ${counted(changing.length, "next charge")}`}
      consequences={[
        extend
          ? `${counted(changing.length, "trial")} ${changing.length === 1 ? "ends" : "end"} ${days || "?"} days later; nothing is charged until then.`
          : `${counted(changing.length, "subscription")} ${isAre(changing.length)} next charged on ${date || "the day you choose"}, on the morning run (about 6:30am Lagos time); the period ends then.`,
        ...(left
          ? [
              `${counted(left, "other ticked subscription")} ${extend ? "not on trial" : "not active"} ${isAre(left)} left as ${left === 1 ? "it is" : "they are"}.`,
            ]
          : []),
        "Each change is in the audit log with your reason.",
      ]}
      confirmLabel={extend ? "Extend them" : "Move them"}
      ready={extend ? Number(days) >= 1 && Number(days) <= 90 : !!date}
      notReadyReason={extend ? "Extend by 1 to 90 days." : "Choose the day."}
      onConfirm={async (reason) => {
        const res = await authRequest<{ changed: number; skipped: { business: string; why: string }[] }>(
          "/api/subscriptions/bulk",
          "POST",
          {
            action,
            businessIds: changing.map((r) => r.businessId),
            reason,
            ...(extend ? { days: Number(days) } : { date }),
          },
        );
        done(`${counted(res.changed, "subscription")} changed`);
        if (res.skipped.length) {
          setSkipped(res.skipped);
          throw {
            status: 0,
            code: "partly",
            message: `${counted(res.skipped.length, "subscription")} couldn't be changed: ${res.skipped.map((s) => `${s.business} (${s.why})`).join(", ")}`,
          };
        }
        onDone();
      }}
    >
      {extend ? (
        <Field id="bulk-days" label="Extend by (days)">
          {(a) => (
            <Input
              {...a}
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))}
            />
          )}
        </Field>
      ) : (
        <Field id="bulk-date" label="Next charge on">
          {(a) => <Input {...a} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
        </Field>
      )}
    </ConfirmSheet>
  );
}
