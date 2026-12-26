"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";

import {
  type AddFlowDef,
  type AddFlowProps,
  type AddKind,
  type AddRecords,
  FlowHostContext,
  type FlowHostValue,
  type Prefill,
} from "./frame";
import { CustomerFlow } from "@/app/(dashboard)/customers/_components/customer-flow";
import { SupplierFlow } from "@/app/(dashboard)/suppliers/_components/supplier-flow";

export { useFlowHost, useFlows } from "./frame";

/** What the host knows from the shell that an add flow starts with. */
type Defaults = { termsDays: number };
const DefaultsContext = React.createContext<Defaults>({ termsDays: 14 });

function AddCustomer({ prefill, onClose, onDone }: AddFlowProps<"customer">) {
  const { termsDays } = React.useContext(DefaultsContext);
  return (
    <CustomerFlow
      defaultTermsDays={termsDays}
      prefill={prefill}
      onClose={onClose}
      onSaved={(message, customer) => onDone(customer, message)}
    />
  );
}

function AddSupplier({ prefill, onClose, onDone }: AddFlowProps<"supplier">) {
  return (
    <SupplierFlow prefill={prefill} onClose={onClose} onSaved={(message, supplier) => onDone(supplier, message)} />
  );
}

/**
 * Every add flow, by kind (docs/flows.md, "Add it where you need it"). A new kind (an item, a batch,
 * a house, a person, an expense, an invoice, a contract) is its record in `AddRecords` (frame.tsx),
 * its flow taking `AddFlowProps` here, and the permission that saves one.
 */
export const ADD_FLOWS: { [K in AddKind]: AddFlowDef<K> & { permission: string } } = {
  customer: { noun: "customer", Flow: AddCustomer, permission: "customer.write" },
  supplier: { noun: "supplier", Flow: AddSupplier, permission: "supplier.write" },
};

type Opened = { kind: AddKind; prefill: Prefill; onDone?: (record: AddRecords[AddKind]) => void };

/**
 * The flow host, in the dashboard shell: the add flows this person may run (a pick step's "Add"
 * runs them inside its flow), and `useFlows().open(kind, { prefill, onDone })` to run one on its own
 * from any screen and get the new record back. A record added either way fetches the page's lists
 * again, so it shows.
 */
export function FlowHost({
  allowed,
  termsDays,
  children,
}: {
  /** The permissions this person has that save a record (`customer.write`): the kinds they may add. */
  allowed: readonly string[];
  /** Settings' days to pay: a new customer's to start with. */
  termsDays: number;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [opened, setOpened] = React.useState<Opened | null>(null);
  const key = allowed.join(",");
  const flows = React.useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(ADD_FLOWS) as AddKind[])
          .filter((k) => key.split(",").includes(ADD_FLOWS[k].permission))
          .map((k) => [k, ADD_FLOWS[k]]),
      ) as FlowHostValue["flows"],
    [key],
  );
  const added = React.useCallback(() => router.refresh(), [router]);
  const value = React.useMemo<FlowHostValue>(
    () => ({
      flows,
      added,
      open: (kind, options = {}) =>
        flows[kind] &&
        setOpened({
          kind,
          prefill: options.prefill ?? {},
          onDone: options.onDone as Opened["onDone"],
        }),
    }),
    [flows, added],
  );
  const Flow = opened ? (flows[opened.kind]?.Flow as React.ComponentType<AddFlowProps> | undefined) : undefined;

  return (
    <DefaultsContext.Provider value={React.useMemo(() => ({ termsDays }), [termsDays])}>
      <FlowHostContext.Provider value={value}>
        {children}
        {opened && Flow && (
          <Flow
            prefill={opened.prefill}
            onClose={() => setOpened(null)}
            onDone={(record, message) => {
              setOpened(null);
              toast.success(message);
              added();
              opened.onDone?.(record);
            }}
          />
        )}
      </FlowHostContext.Provider>
    </DefaultsContext.Provider>
  );
}
