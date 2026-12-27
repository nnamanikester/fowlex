"use client";

import * as React from "react";

import { CodeField, PasswordField } from "../proof-fields";
import { Field } from "@/components/auth";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Sheet } from "@/components/ui/sheet";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { apiRequest } from "@/lib/auth/client";
import { useAction } from "@/lib/use-action";
import type { WithdrawPanel } from "@/lib/wallets/withdrawals";

import { type SheetProps } from "./withdraw-sheet";

/** Who may withdraw, and above what another owner approves. */
export function SettingsSheet({ panel, onClose, onDone }: SheetProps & { panel: WithdrawPanel }) {
  const [finance, setFinance] = React.useState(panel.financeMayWithdraw);
  const [above, setAbove] = React.useState<number | null>(panel.approvalAboveKobo);
  const [password, setPassword] = React.useState("");
  const [code, setCode] = React.useState("");
  const action = useAction();
  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Who may withdraw"
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            size="lg"
            fullWidth
            loading={action.busy}
            disabled={!password || code.length !== 6}
            reason="Enter your password and the code."
            onClick={() =>
              void action.run(
                () =>
                  apiRequest("/api/wallet/security", "PATCH", {
                    financeMayWithdraw: finance,
                    approvalAboveKobo: above,
                    password,
                    code,
                  }),
                { success: "Saved.", onSuccess: onDone },
              )
            }
          >
            Save
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-fg">Finance may withdraw</p>
            <p className="text-xs text-fg-muted">With their own PIN and code, like an owner.</p>
          </div>
          <ToggleSwitch checked={finance} onChange={setFinance} ariaLabel="Finance may withdraw" />
        </div>
        <Field
          id="approval-above"
          label="Another owner approves above"
          error={action.fieldError("approvalAboveKobo")}
          hint="Leave empty for no second owner."
        >
          {(a11y) => <MoneyInput {...a11y} value={above} onChange={setAbove} placeholder="500,000.00" />}
        </Field>
        <PasswordField value={password} onChange={setPassword} action={action} />
        <CodeField purpose="settings" value={code} onChange={setCode} action={action} />
      </div>
    </Sheet>
  );
}
