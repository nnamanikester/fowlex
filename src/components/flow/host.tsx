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
import { FlowSheet } from "./flow";
import { ChicksFlow } from "@/app/(dashboard)/batches/_components/chicks-flow";
import { CustomerFlow } from "@/app/(dashboard)/customers/_components/customer-flow";
import { AddItemFlow } from "@/app/(dashboard)/inventory/_components/add-item-flow";
import { AddPersonFlow } from "@/app/(dashboard)/people/_components/add-person-flow";
import { AddHouseFlow } from "@/app/(dashboard)/settings/houses/_components/house-flow";
import { SupplierFlow } from "@/app/(dashboard)/suppliers/_components/supplier-flow";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { ChicksOptions } from "@/lib/batches/chicks-options";
import { today } from "@/lib/dates";

export { useFlowHost, useFlows } from "./frame";

/** What the host knows from the shell that an add flow starts with. */
type Defaults = { termsDays: number; density: number };
const DefaultsContext = React.createContext<Defaults>({ termsDays: 14, density: 10 });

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

/** An item for the store: its name, its kind (the unit follows), and counted or logged every day. */
function AddItem({ prefill, onClose, onDone }: AddFlowProps<"item">) {
  return <AddItemFlow prefill={prefill} onClose={onClose} onSaved={(item, message) => onDone(item, message)} />;
}

/** A house: its name and how many birds it holds. */
function AddHouse({ prefill, onClose, onDone }: AddFlowProps<"house">) {
  const { density } = React.useContext(DefaultsContext);
  return (
    <AddHouseFlow
      houses={[]}
      density={density}
      prefill={prefill}
      quick
      onClose={onClose}
      onSaved={(message, house) => onDone(house, message)}
    />
  );
}

/** Someone who works on the farm: their name, their job and their pay (which the service needs). */
function AddPerson({ prefill, onClose, onDone }: AddFlowProps<"person">) {
  const [day] = React.useState(today);
  return (
    <AddPersonFlow
      batches={[]}
      today={day}
      prefill={prefill}
      quick
      onClose={onClose}
      onSaved={(message, _id, person) => person && onDone(person, message)}
    />
  );
}

/** A batch: what "Book chicks" asks (or "Chicks go in", `prefill.mode: "place"`), from the farm's houses and hatcheries. */
function AddBatch({ prefill, onClose, onDone }: AddFlowProps<"batch">) {
  const [options, setOptions] = React.useState<ChicksOptions | string | null>(null);
  const [day] = React.useState(today);
  React.useEffect(() => {
    let live = true;
    apiRequest<ChicksOptions>("/api/batches/chicks", "GET").then(
      (o) => live && setOptions(o),
      (e) => live && setOptions(asProblem(e).message),
    );
    return () => {
      live = false;
    };
  }, []);
  const mode = prefill.mode === "place" ? "place" : "book";
  if (!options || typeof options === "string")
    return (
      <FlowSheet
        title={mode === "book" ? "Book chicks" : "Chicks go in"}
        onClose={onClose}
        step="wait"
        order={["wait"]}
      >
        {options ? (
          <p role="alert" className="text-base text-danger-fg">
            {options}
          </p>
        ) : (
          <div className="space-y-3" aria-label="Loading">
            <Skeleton className="h-9 w-3/4" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        )}
      </FlowSheet>
    );
  return (
    <ChicksFlow
      mode={mode}
      houses={options.houses}
      hatcheries={options.hatcheries}
      last={options.last}
      today={day}
      canPay={options.canPay}
      canManageHouses={options.canManageHouses}
      onClose={onClose}
      onSaved={(batch, message) => onDone(batch, message)}
    />
  );
}

/**
 * Every add flow, by kind (docs/flows.md, "Add it where you need it"). A new kind (an item, a batch,
 * an expense, an invoice, a contract) is its record in `AddRecords` (frame.tsx),
 * its flow taking `AddFlowProps` here, and the permission that saves one.
 */
export const ADD_FLOWS: { [K in AddKind]: AddFlowDef<K> & { permission: string } } = {
  customer: { noun: "customer", Flow: AddCustomer, permission: "customer.write" },
  supplier: { noun: "supplier", Flow: AddSupplier, permission: "supplier.write" },
  item: { noun: "item", Flow: AddItem, permission: "inventory.write" },
  house: { noun: "house", Flow: AddHouse, permission: "settings.manage" },
  person: { noun: "person", Flow: AddPerson, permission: "people.write" },
  batch: { noun: "batch", Flow: AddBatch, permission: "batch.write" },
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
  density = 10,
  children,
}: {
  /** The permissions this person has that save a record (`customer.write`): the kinds they may add. */
  allowed: readonly string[];
  /** Settings' days to pay: a new customer's to start with. */
  termsDays: number;
  /** Settings' birds a square metre, for a new house's floor area. */
  density?: number;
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
    <DefaultsContext.Provider value={React.useMemo(() => ({ termsDays, density }), [termsDays, density])}>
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
