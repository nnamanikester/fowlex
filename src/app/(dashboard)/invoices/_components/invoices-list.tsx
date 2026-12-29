"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, ReceiptText } from "lucide-react";
import { toast } from "sonner";

import { InvoiceSheet } from "./invoice-sheet";
import { InvoiceFlow } from "./invoice-flow";
import { useFlows } from "@/components/flow/frame";
import { EmptyState, Fab, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { useListParams } from "@/components/tables/list-params";
import { ServerPager } from "@/components/tables/server-pager";
import { formatRange } from "@/lib/dates";
import { INVOICE_STATUS_LABELS, INVOICE_TONE } from "@/lib/invoices/rules";
import type { InvoiceView } from "@/lib/invoices/service";
import { formatNaira } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import { cn } from "@/lib/utils";
import { refreshWhenOnline } from "@/lib/offline/outbox";

const day = (d: string) => formatRange({ from: d, to: d });

/** What the list's filter shows, kept in the address as `?invoices=` (to be paid when unsaid). */
export type InvoicesListShow = "unpaid" | "paid" | "all";
export const readInvoicesListShow = (v: string | undefined): InvoicesListShow =>
  v === "paid" || v === "all" ? v : "unpaid";
/** The list's page in the address: its own name, so other lists on the same screen keep theirs. */
export const INVOICES_LIST_PAGE = "invoicesPage";

/**
 * Invoices as a list that opens each in its sheet, with "New invoice", a page at a time from the
 * server (its page in `?invoicesPage=`). On a customer's page (theirs, the customer already set);
 * with `filters`, to be paid, paid or all, in `?invoices=`.
 */
export function InvoicesList({
  invoices,
  anyInvoices,
  owedKobo,
  show = "unpaid",
  customers,
  customerId,
  vatRateBps,
  today,
  canWrite,
  canPay = false,
  simulated = false,
  start,
  openInvoice,
  title = "Invoices",
  description,
  filters = false,
  fab = false,
  showCustomer = true,
}: {
  /** One page of the invoices the filter shows. */
  invoices: Paged<InvoiceView>;
  /** Whether there's any invoice here at all, whatever the filter. */
  anyInvoices: boolean;
  /** What's still to be paid on all of them (not just the page's). */
  owedKobo: number;
  show?: InvoicesListShow;
  customers: { id: string; name: string; email: string }[];
  customerId?: string;
  vatRateBps: number | null;
  today: string;
  canWrite: boolean;
  canPay?: boolean;
  simulated?: boolean;
  /** Open "New invoice" at once, for a customer and orders (from an order's "Make an invoice"). */
  start?: { customerId?: string; orderIds?: string[] };
  /** Open this invoice at once (from an order's "See its invoice"), read on its own. */
  openInvoice?: InvoiceView | null;
  title?: string;
  description?: string;
  filters?: boolean;
  fab?: boolean;
  showCustomer?: boolean;
}) {
  const router = useRouter();
  const { params, go, pending } = useListParams();
  const [open, setOpen] = React.useState<InvoiceView | "new" | null>(start ? "new" : (openInvoice ?? null));
  // Only this list's page moves: any other list's on the screen stays where it is.
  const others = { page: params.get("page") ?? undefined };
  const shown = invoices.rows;
  const owed = owedKobo;
  // Through the flow host (it comes back here, the new invoice listed), or on its own outside it.
  const flows = useFlows();
  const write = () => (flows.can("invoice") ? flows.open("invoice", { prefill: { customerId } }) : setOpen("new"));
  const add = canWrite ? (
    <Button size="sm" disabled={!customers.length} reason="Add a customer first." onClick={write}>
      <Plus /> Write an invoice
    </Button>
  ) : undefined;
  const done = (message: string) => {
    setOpen(null);
    toast.success(message);
    // With no signal, the page isn't fetched again (it would fail): what was saved is on the phone.
    refreshWhenOnline(router);
  };

  return (
    <>
      <Panel
        title={title}
        description={description ?? (owed > 0 ? `${formatNaira(owed)} still to be paid.` : undefined)}
        actions={anyInvoices ? add : undefined}
        flush
      >
        {filters && anyInvoices && (
          <div className="px-5 pb-3">
            <Segmented
              label="Show"
              value={show}
              onChange={(v) =>
                go({ ...others, invoices: v === "unpaid" ? undefined : v, [INVOICES_LIST_PAGE]: undefined })
              }
              options={[
                { value: "unpaid", label: "To be paid" },
                { value: "paid", label: "Paid" },
                { value: "all", label: "All" },
              ]}
            />
          </div>
        )}
        {!anyInvoices ? (
          <EmptyState
            icon={<ReceiptText />}
            title="No invoices yet"
            description="Once an order is delivered, bill it here: the invoice is numbered, worked out with VAT if it's on, and emailed as a PDF."
            action={add}
          />
        ) : shown.length === 0 ? (
          <EmptyState title="Nothing here" description="No invoices match this filter." />
        ) : (
          <ul className={cn("divide-y divide-line", pending && "opacity-60 transition-opacity")} aria-busy={pending}>
            {shown.map((i) => (
              <li key={i.id}>
                <button
                  type="button"
                  onClick={() => setOpen(i)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate font-semibold text-fg">
                      {showCustomer ? i.customerName : i.number}
                    </span>
                    <span className="num block text-xs text-fg-muted">
                      {showCustomer && `${i.number} · `}due {day(i.dueDate)}
                    </span>
                  </span>
                  <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                    <span className="block font-semibold text-fg">
                      {formatNaira(i.status === "paid" || i.status === "void" ? i.totalKobo : i.balanceKobo)}
                    </span>
                    <Badge tone={INVOICE_TONE[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {invoices.total > invoices.size && (
          <div className="border-t border-line px-5 py-3">
            <ServerPager
              page={invoices.page}
              size={invoices.size}
              total={invoices.total}
              onPage={(p) => go({ ...others, [INVOICES_LIST_PAGE]: p > 1 ? String(p) : undefined })}
            />
          </div>
        )}
      </Panel>
      {fab && canWrite && customers.length > 0 && <Fab label="Write an invoice" icon={<Plus />} onClick={write} />}
      {open === "new" ? (
        <InvoiceFlow
          customers={customers}
          customerId={start?.customerId ?? customerId}
          orderIds={start?.orderIds}
          vatRateBps={vatRateBps}
          today={today}
          onClose={() => {
            setOpen(null);
            if (start) router.replace("/invoices", { scroll: false });
          }}
          onSaved={(message) => {
            done(message);
            if (start) router.replace("/invoices", { scroll: false });
          }}
        />
      ) : (
        open && (
          <InvoiceSheet
            invoice={open}
            canWrite={canWrite}
            canPay={canPay}
            simulated={simulated}
            today={today}
            onClose={() => setOpen(null)}
            onSaved={done}
          />
        )
      )}
    </>
  );
}
