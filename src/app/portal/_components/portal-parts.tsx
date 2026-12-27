import Link from "next/link";
import { ChevronRight, Landmark } from "lucide-react";

import { PortalSignOut } from "../sign-out";
import { EmptyState, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { PER_UNIT, STATUS_LABELS } from "@/lib/contracts/rules";
import { formatRange } from "@/lib/dates";
import { INVOICE_STATUS_LABELS, INVOICE_TONE } from "@/lib/invoices/rules";
import { formatNaira } from "@/lib/money";
import { portalContracts, portalFarm, portalInvoices, portalOrders } from "@/lib/portal/service";
import { ORDER_STATUS_LABELS, ORDER_TONE } from "@/lib/sales/rules";

/**
 * The portal's parts (17.11): what's owed first, then the invoices, orders and contracts, each
 * loading on its own. A login not linked to a customer yet sees the header say so, and nothing else.
 */
type Props = { user: CurrentUser; today: string };

const day = (d: string) => formatRange({ from: d, to: d });

/** Null for a login no customer is linked to (the header says so); anything else is thrown. */
async function linked<T>(load: Promise<T>): Promise<T | null> {
  return load.catch((e: unknown) => {
    if (e instanceof HttpError && e.code === "no_customer") return null;
    throw e;
  });
}

/** Welcome, with the farm's name, or what to do when the login isn't linked yet. */
export async function HeaderPart({ user }: Pick<Props, "user">) {
  const farm = await linked(portalFarm(user));
  if (!farm)
    return (
      <>
        <Header name={user.name} />
        <Panel>
          <EmptyState
            title="Your account isn't linked yet"
            description="Ask the farm to send you a new invite from your customer page, then sign in with it."
          />
        </Panel>
      </>
    );
  return <Header name={user.name} farm={farm.name} />;
}

/** What they owe the farm, and how to pay it. */
export async function OwedPart({ user, today }: Props) {
  const [mine, farm] = await Promise.all([linked(portalInvoices(user, today)), linked(portalFarm(user))]);
  if (!mine || !farm) return null;
  const home = { ...mine, farm };
  const unpaid = home.invoices.filter((i) => i.balanceKobo > 0);
  return (
    <section className="rounded-xl border border-line bg-surface p-5 shadow-card">
      <p className="text-sm text-fg-muted">You owe {home.farm.name}</p>
      <p className="num text-3xl font-bold text-fg-heading">{formatNaira(home.owedKobo)}</p>
      <p className="mt-1 text-sm text-fg-muted">
        {unpaid.length === 0
          ? "Nothing to pay. Thank you."
          : unpaid.length === 1
            ? `On 1 invoice, due ${day(unpaid[0].dueDate)}.`
            : `On ${unpaid.length} invoices.`}
      </p>
      {home.farm.bank && home.owedKobo > 0 && (
        <p className="mt-4 flex items-start gap-2 rounded-lg bg-surface-subtle px-3 py-2.5 text-sm text-fg">
          <Landmark className="mt-0.5 size-4 shrink-0 text-fg-muted" aria-hidden />
          <span>
            Pay by transfer to <strong>{home.farm.bank.accountName}</strong>, {home.farm.bank.bankName}{" "}
            <strong className="num">{home.farm.bank.accountNumber}</strong>, with the invoice number as the reference.
          </span>
        </p>
      )}
    </section>
  );
}

/** Their invoices, each opening its own page. */
export async function InvoicesPart({ user, today }: Props) {
  const home = await linked(portalInvoices(user, today));
  if (!home) return null;
  return (
    <Panel title="Invoices" flush>
      {home.invoices.length === 0 ? (
        <EmptyState title="No invoices yet" description="Invoices for your orders show here once they're sent." />
      ) : (
        <ul className="divide-y divide-line">
          {home.invoices.map((i) => (
            <li key={i.id}>
              <Link
                href={`/portal/invoices/${i.id}`}
                className="focus-ring flex items-center gap-3 px-5 py-3.5 hover:bg-surface-subtle"
              >
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="block font-semibold text-fg">{i.number}</span>
                  <span className="num block text-xs text-fg-muted">
                    {day(i.issueDate)} · due {day(i.dueDate)}
                  </span>
                </span>
                <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                  <span className="block font-semibold text-fg">{formatNaira(i.balanceKobo || i.totalKobo)}</span>
                  <Badge tone={INVOICE_TONE[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</Badge>
                </span>
                <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Their orders. */
export async function OrdersPart({ user }: Pick<Props, "user">) {
  const orders = await linked(portalOrders(user));
  if (!orders) return null;
  const home = { orders };
  return (
    <Panel title="Orders" flush>
      {home.orders.length === 0 ? (
        <EmptyState title="No orders yet" description="Your orders of birds show here." />
      ) : (
        <ul className="divide-y divide-line">
          {home.orders.map((o) => (
            <li key={o.id} className="flex items-center gap-3 px-5 py-3">
              <span className="min-w-0 flex-1 space-y-1">
                <span className="block font-semibold text-fg">{o.number}</span>
                <span className="num block text-xs text-fg-muted">
                  {o.lines.reduce((n, l) => n + l.birds, 0).toLocaleString("en-NG")} birds ·{" "}
                  {day(o.deliveredOn ?? o.deliveryDate)}
                </span>
              </span>
              <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                <span className="block font-semibold text-fg">{formatNaira(o.totalKobo)}</span>
                <Badge tone={ORDER_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
              </span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** Their contracts, when there are any. */
export async function ContractsPart({ user, today }: Props) {
  const contracts = await linked(portalContracts(user, today));
  if (!contracts?.length) return null;
  const home = { contracts };
  return (
    <Panel title="Contracts" flush>
      <ul className="divide-y divide-line">
        {home.contracts.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-5 py-3">
            <span className="min-w-0 flex-1 space-y-1">
              <span className="block font-semibold text-fg">{c.number}</span>
              <span className="num block text-xs text-fg-muted">
                {formatRange({ from: c.startDate, to: c.terminatedOn ?? c.endDate })} · pay in {c.termsDays} days
              </span>
            </span>
            <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
              <span className="block font-semibold text-fg">
                {formatNaira(c.priceKobo)} <span className="font-normal text-fg-muted">{PER_UNIT[c.pricing]}</span>
              </span>
              <Badge tone={c.status === "active" ? "success" : "neutral"}>{STATUS_LABELS[c.status]}</Badge>
            </span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/** How to reach the farm with a question. */
export async function ContactPart({ user }: Pick<Props, "user">) {
  const farm = await linked(portalFarm(user));
  if (!farm || !(farm.phone || farm.email)) return null;
  const home = { farm };
  return (
    <p className="text-center text-sm text-fg-muted">
      Questions? Call {home.farm.name}
      {home.farm.phone && ` on ${home.farm.phone}`}
      {home.farm.email && ` or email ${home.farm.email}`}.
    </p>
  );
}

function Header({ name, farm }: { name: string; farm?: string }) {
  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0">
        {farm && <p className="text-sm font-semibold text-brand-fg">{farm}</p>}
        <h1 className="text-2xl font-bold text-fg-heading [overflow-wrap:anywhere]">Welcome, {name}</h1>
      </div>
      <PortalSignOut />
    </header>
  );
}
