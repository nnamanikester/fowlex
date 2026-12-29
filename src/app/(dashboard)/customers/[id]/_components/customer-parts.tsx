import { ContractsList } from "../../../contracts/_components/contracts-list";
import { InvoicesList } from "../../../invoices/_components/invoices-list";
import { OrdersList } from "../../../sales/_components/orders-list";
import { sellable } from "../../../sales/_components/sellable";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listBatches } from "@/lib/batches/service";
import { listContracts, listTemplates, usualTerms } from "@/lib/contracts/service";
import type { CustomerView } from "@/lib/customers/service";
import { chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { hasInvoices, invoiceSums, pageInvoices } from "@/lib/invoices/service";
import { loadSettings } from "@/lib/page-data";
import { paystackMode } from "@/lib/paystack/client";
import { listOrders } from "@/lib/sales/service";

/**
 * A customer's page's sections (17.6): the customer shows first; their invoices, orders and
 * contracts each load on their own.
 */
type Props = { user: CurrentUser; customer: CustomerView; today: string };

/** Their invoices, a page at a time (`?invoicesPage=`), with what they owe on all of them. */
export async function InvoicesPart({ user, customer, today, page }: Props & { page: number }) {
  const [invoices, anyInvoices, owed, settings] = await Promise.all([
    pageInvoices(user.businessId, { customerId: customer.id }, { page, size: 20 }, today),
    hasInvoices(user.businessId, customer.id),
    invoiceSums(user.businessId, { customerId: customer.id, show: "unpaid" }, today),
    loadSettings(user.businessId),
  ]);
  return (
    <InvoicesList
      invoices={invoices}
      anyInvoices={anyInvoices}
      owedKobo={owed.balanceKobo}
      customers={customer.status === "active" ? [{ id: customer.id, name: customer.name, email: customer.email }] : []}
      customerId={customer.id}
      vatRateBps={settings.vatEnabled ? settings.vatRateBps : null}
      today={today}
      canWrite={can(user.role, "invoice.write")}
      canPay={can(user.role, "payment.write")}
      simulated={paystackMode() === "simulated"}
      showCustomer={false}
    />
  );
}

/** Their orders, with what a new one for them chooses from. */
export async function OrdersPart({ user, customer, today }: Props) {
  const [orders, batches, trays, chicks] = await Promise.all([
    listOrders(user.businessId, { customerId: customer.id }),
    listBatches(user.farmId, today),
    eggTraysInStock(user.farmId),
    chicksInStock(user.farmId),
  ]);
  return (
    <OrdersList
      orders={orders}
      customers={customer.status === "active" ? [{ id: customer.id, name: customer.name }] : []}
      customerId={customer.id}
      batches={sellable(batches)}
      eggTrays={Math.max(0, Math.floor(trays))}
      chicksInStock={Math.max(0, chicks)}
      today={today}
      canWrite={can(user.role, "sales.write")}
      showCustomer={false}
    />
  );
}

/** Their contracts, with the templates and the usual terms to write another. */
export async function ContractsPart({ user, customer, today }: Props) {
  const [contracts, templates, usual] = await Promise.all([
    listContracts(user.businessId, { customerId: customer.id, today }),
    listTemplates(user.businessId),
    usualTerms(user.businessId, customer.id),
  ]);
  return (
    <ContractsList
      contracts={contracts}
      customers={customer.status === "active" ? [customer] : []}
      customerId={customer.id}
      templates={templates}
      usual={usual}
      today={today}
      canWrite={can(user.role, "contract.write")}
      showCustomer={false}
      description="While one runs, their orders use its price."
    />
  );
}
