"use client";

import * as React from "react";
import { Trash2, Truck } from "lucide-react";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

import type { OrderSheetState } from "./use-order-sheet";
/** The sheet's foot: the total, what's wrong, and the buttons for where the order stands. */
export function OrderFooter({ s }: { s: OrderSheetState }) {
  const {
    setMode,
    submitted,
    setCancelling,
    action,
    status,
    delivering,
    editable,
    total,
    problems,
    send,
    overCredit,
    order,
  } = s;
  return editable ? (
    <div className="space-y-2">
      <p className="num flex items-baseline justify-between text-sm" aria-live="polite">
        <span className="text-fg-muted">Total</span>
        <span className="text-lg font-semibold text-fg">{formatNaira(total)}</span>
      </p>
      <ActionFeedback action={action} />
      {submitted && problems[0] && !action.failure && (
        <p role="alert" className="text-sm font-medium text-danger-fg">
          {problems[0]}
        </p>
      )}
      {overCredit ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="secondary" size="lg" disabled={action.busy} onClick={() => action.clear()}>
            Change it
          </Button>
          <Button size="lg" loading={action.busy} onClick={() => send(true)}>
            Save anyway
          </Button>
        </div>
      ) : delivering ? (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="ghost" size="lg" disabled={action.busy} onClick={() => setMode("book")}>
            Back
          </Button>
          <Button size="lg" loading={action.isPending("deliver")} disabled={action.busy} onClick={() => send()}>
            <Truck /> Mark delivered
          </Button>
        </div>
      ) : order ? (
        <>
          <div className={cn("grid gap-2", status === "pending" && "grid-cols-2")}>
            <Button
              changes
              variant={status === "pending" ? "secondary" : "primary"}
              size="lg"
              loading={action.isPending("save")}
              disabled={action.busy}
              onClick={() => send()}
            >
              Save changes
            </Button>
            {status === "pending" && (
              <Button size="lg" disabled={action.busy} onClick={() => setMode("deliver")}>
                <Truck /> Delivered
              </Button>
            )}
          </div>
          <Button
            changes
            variant="ghost"
            fullWidth
            className="text-danger-fg"
            disabled={action.busy}
            onClick={() => setCancelling(true)}
          >
            <Trash2 /> Delete order
          </Button>
        </>
      ) : (
        <Button size="lg" fullWidth loading={action.isPending("save")} disabled={action.busy} onClick={() => send()}>
          Book order
        </Button>
      )}
    </div>
  ) : (
    <Button size="lg" fullWidth onClick={() => setMode("deliver")}>
      <Truck /> Delivered
    </Button>
  );
}
