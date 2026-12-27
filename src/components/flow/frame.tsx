"use client";

import * as React from "react";

import type { BatchView } from "@/lib/batches/service";
import type { ContractView } from "@/lib/contracts/service";
import type { ExpenseView } from "@/lib/expenses/service";
import type { InvoiceView } from "@/lib/invoices/service";
import type { CustomerView } from "@/lib/customers/service";
import type { HouseView } from "@/lib/houses/service";
import type { ItemView } from "@/lib/inventory/items";
import type { EmployeeView } from "@/lib/people/service";
import type { SupplierView } from "@/lib/suppliers/service";

/*
 * Adding what a flow needs where it's needed (docs/flows.md, "Add it where you need it"). Two
 * contexts, kept here with no heavy imports so the kit and the add flows can both read them:
 *
 * - The host (`host.tsx`, in the dashboard shell) knows the add flows by kind and opens one on its
 *   own, from any screen (`useFlows().open`).
 * - Each `FlowSheet` is a frame: a pick step's "Add" runs the kind's add flow inside it, as nested
 *   steps, and hands the new record back to the flow that asked.
 */

/** What each add flow makes: the record the flow that asked gets back. */
/**
 * Added with no signal: kept on the phone under this request id until it's sent. Whatever uses it
 * is kept too, after it (`sendOrKeep`'s `after`), so they land in order.
 */
export type Queued = { queued?: string };

export type AddRecords = {
  customer: CustomerView & Queued;
  supplier: SupplierView & Queued;
  item: ItemView & Queued;
  house: HouseView & Queued;
  person: EmployeeView & Queued;
  batch: BatchView;
  expense: ExpenseView;
  invoice: InvoiceView;
  contract: ContractView;
};
export type AddKind = keyof AddRecords;

/** What an add flow is started with: the name typed in the search, and anything the asker knows. */
export type Prefill = { name?: string; [key: string]: unknown };

/** Every add flow takes these, whether it runs on its own or inside another flow. */
export type AddFlowProps<K extends AddKind = AddKind> = {
  prefill: Prefill;
  onClose: () => void;
  /** Saved: the new record, and the words to say so. */
  onDone: (record: AddRecords[K], message: string) => void;
};

export type AddFlowDef<K extends AddKind = AddKind> = {
  /** "customer": "Add a new customer". */
  noun: string;
  Flow: React.ComponentType<AddFlowProps<K>>;
};

export type FlowHostValue = {
  /** The add flows this person may run (one their role can't save isn't offered). */
  flows: Partial<{ [K in AddKind]: AddFlowDef<K> }>;
  /** Opens a kind's add flow on its own, over the page. */
  open: <K extends AddKind>(kind: K, options?: { prefill?: Prefill; onDone?: (record: AddRecords[K]) => void }) => void;
  /** A record of this kind was added: the lists that show them are fetched again. */
  added: (kind: AddKind) => void;
};

export const FlowHostContext = React.createContext<FlowHostValue | null>(null);

/** The host, or null outside the dashboard shell (a test, a public page). */
export const useFlowHost = () => React.useContext(FlowHostContext);

/** An add flow to run inside a frame, and what to do with what it makes. */
export type Nested = {
  kind: AddKind;
  prefill: Prefill;
  onDone: (record: AddRecords[AddKind]) => void;
};

/** A flow's frame (its `FlowSheet`): `nest` runs an add flow inside it. */
export const FlowFrameContext = React.createContext<{ nest: (nested: Nested) => void } | null>(null);

/**
 * Set around an add flow running inside another flow's frame: its `FlowSheet` draws only its
 * steps, its bar goes in the frame's footer (`slot`), and Back from its first question (`back`)
 * returns to the question that asked.
 */
export const NestedContext = React.createContext<{
  title: string;
  back: () => void;
  slot: HTMLElement | null;
} | null>(null);

/** Opens an add flow from any screen in the shell: `useFlows().open("customer", { onDone })`. */
export function useFlows() {
  const host = React.useContext(FlowHostContext);
  return {
    open: host?.open ?? (() => undefined),
    /** Whether this person may add this kind here. */
    can: (kind: AddKind) => !!host?.flows[kind],
  };
}
