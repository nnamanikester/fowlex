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
import { ContractFlow } from "@/app/(dashboard)/contracts/_components/contract-flow";
import { type SpendProps, useSpending } from "@/app/(dashboard)/expenses/_components/expenses-board";
import type { SpendDefaults } from "@/app/(dashboard)/expenses/_components/spend-sheet";
import { InvoiceFlow } from "@/app/(dashboard)/invoices/_components/invoice-flow";
import { CustomerFlow } from "@/app/(dashboard)/customers/_components/customer-flow";
import { AddItemFlow } from "@/app/(dashboard)/inventory/_components/add-item-flow";
import { AddPersonFlow } from "@/app/(dashboard)/people/_components/add-person-flow";
import { AddHouseFlow } from "@/app/(dashboard)/settings/houses/_components/house-flow";
import { SupplierFlow } from "@/app/(dashboard)/suppliers/_components/supplier-flow";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest, asProblem } from "@/lib/auth/client";
import type { ChicksOptions } from "@/lib/batches/chicks-options";
import { today } from "@/lib/dates";
import { setReopener } from "./reopen";
import { refreshWhenOnline } from "@/lib/offline/outbox";
import type { ContractOptions, ExpenseOptions, InvoiceOptions } from "@/lib/flows/options";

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

/** What a flow loads before its first question: the options, or the words to say why they didn't come. */
function useOptions<T>(url: string) {
  const [options, setOptions] = React.useState<T | string | null>(null);
  React.useEffect(() => {
    let live = true;
    apiRequest<T>(url, "GET").then(
      (o) => live && setOptions(o),
      (e) => live && setOptions(asProblem(e).message),
    );
    return () => {
      live = false;
    };
  }, [url]);
  return options;
}

/** The flow's sheet while its options load, or saying why they didn't. */
function Waiting({ title, problem, onClose }: { title: string; problem: string | null; onClose: () => void }) {
  return (
    <FlowSheet title={title} onClose={onClose} step="wait" order={["wait"]}>
      {problem ? (
        <p role="alert" className="text-base text-danger-fg">
          {problem}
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
}

const loaded = <T,>(o: T | string | null): o is T => !!o && typeof o !== "string";

/** A batch: what "Book chicks" asks (or "Chicks go in", `prefill.mode: "place"`), from the farm's houses and hatcheries. */
function AddBatch({ prefill, onClose, onDone }: AddFlowProps<"batch">) {
  const options = useOptions<ChicksOptions>("/api/batches/chicks");
  const [day] = React.useState(today);
  const mode = prefill.mode === "place" ? "place" : "book";
  if (!loaded(options))
    return <Waiting title={mode === "book" ? "Book chicks" : "Chicks go in"} problem={options} onClose={onClose} />;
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
 * Spend money, from anywhere: `prefill.defaults` is what the place knows (the batch on its page, the
 * item running low). Paid now through Paystack, it goes on to the pay step before closing.
 */
function AddExpense({ prefill, onClose, onDone }: AddFlowProps<"expense">) {
  const options = useOptions<ExpenseOptions>("/api/flows/expense");
  const [day] = React.useState(today);
  if (!loaded(options)) return <Waiting title="Spend money" problem={options} onClose={onClose} />;
  return (
    <Spending
      props={{ ...options, today: day }}
      defaults={(prefill.defaults as SpendDefaults | undefined) ?? {}}
      onClose={onClose}
      onDone={onDone}
    />
  );
}

function Spending({
  props,
  defaults,
  onClose,
  onDone,
}: {
  props: SpendProps;
  defaults: SpendDefaults;
  onClose: () => void;
  onDone: AddFlowProps<"expense">["onDone"];
}) {
  const { sheets, active } = useSpending(props, { spend: defaults }, onDone);
  // Closed (or paid and closed): back to where it was opened.
  React.useEffect(() => {
    if (!active) onClose();
  }, [active, onClose]);
  return sheets;
}

/** Billing a customer, from anywhere: `prefill.customerId` (their page) isn't asked. */
function AddInvoice({ prefill, onClose, onDone }: AddFlowProps<"invoice">) {
  const options = useOptions<InvoiceOptions>("/api/flows/invoice");
  const [day] = React.useState(today);
  if (!loaded(options)) return <Waiting title="Bill a customer" problem={options} onClose={onClose} />;
  return (
    <InvoiceFlow
      customers={options.customers}
      customerId={typeof prefill.customerId === "string" ? prefill.customerId : undefined}
      orderIds={Array.isArray(prefill.orderIds) ? (prefill.orderIds as string[]) : undefined}
      vatRateBps={options.vatRateBps}
      today={day}
      onClose={onClose}
      onSaved={(message, invoice) => onDone(invoice, message)}
    />
  );
}

/** Writing a contract, from anywhere: `prefill.customerId` (their page) isn't asked. */
function AddContract({ prefill, onClose, onDone }: AddFlowProps<"contract">) {
  const customerId = typeof prefill.customerId === "string" ? prefill.customerId : undefined;
  const options = useOptions<ContractOptions>(
    `/api/flows/contract${customerId ? `?customerId=${encodeURIComponent(customerId)}` : ""}`,
  );
  const [day] = React.useState(today);
  if (!loaded(options)) return <Waiting title="Write a contract" problem={options} onClose={onClose} />;
  return (
    <ContractFlow
      customers={options.customers}
      customerId={customerId}
      templates={options.templates}
      usual={options.usual}
      today={day}
      onClose={onClose}
      onSaved={(message, contract) => onDone(contract, message)}
    />
  );
}

/**
 * Every add flow, by kind (docs/flows.md, "Add it where you need it"). A new kind (an item, a batch,
 * a vaccination, an order) is its record in `AddRecords` (frame.tsx), its flow taking
 * `AddFlowProps` here, and the permission that saves one. A flow that needs its page's lists loads
 * them first (`useOptions`, `/api/flows/[kind]`).
 */
export const ADD_FLOWS: { [K in AddKind]: AddFlowDef<K> & { permission: string } } = {
  customer: { noun: "customer", Flow: AddCustomer, permission: "customer.write" },
  supplier: { noun: "supplier", Flow: AddSupplier, permission: "supplier.write" },
  item: { noun: "item", Flow: AddItem, permission: "inventory.write" },
  house: { noun: "house", Flow: AddHouse, permission: "settings.manage" },
  person: { noun: "person", Flow: AddPerson, permission: "people.write" },
  batch: { noun: "batch", Flow: AddBatch, permission: "batch.write" },
  expense: { noun: "expense", Flow: AddExpense, permission: "expense.write" },
  invoice: { noun: "invoice", Flow: AddInvoice, permission: "invoice.write" },
  contract: { noun: "contract", Flow: AddContract, permission: "contract.write" },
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
  // With no signal, the page isn't fetched again (it would fail): what was added is on the phone.
  const added = React.useCallback(() => refreshWhenOnline(router), [router]);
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
  // A save refused for a mistake in its answers opens its flow here again, filled in.
  React.useEffect(
    () =>
      setReopener((kind, answers, onDone) => {
        if (!(kind in flows)) return false;
        setOpened({ kind: kind as AddKind, prefill: answers, onDone: () => onDone() });
        return true;
      }),
    [flows],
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
