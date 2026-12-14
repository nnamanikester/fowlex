import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { CustomerDetail } from "./_components/customer-detail";
import { StatementPanel } from "./_components/statement-panel";
import { ContractsList } from "../../contracts/_components/contracts-list";
import { InvoicesList } from "../../invoices/_components/invoices-list";
import { OrdersList } from "../../sales/_components/orders-list";
import { sellable } from "../../sales/_components/sellable";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { paystackMode } from "@/lib/paystack/client";
import { can } from "@/lib/auth/permissions";
import { listContracts, listTemplates } from "@/lib/contracts/service";
import { getCustomer } from "@/lib/customers/service";
import { listBatches } from "@/lib/batches/service";
import { chicksInStock, eggTraysInStock } from "@/lib/inventory/movements";
import { requestToday } from "@/lib/page-data";
import { listInvoices } from "@/lib/invoices/service";
import { listOrders } from "@/lib/sales/service";
import { readSettings } from "@/lib/settings/service";

export const metadata: Metadata = { title: "Customer" };

export default function CustomerPage({ params }: PageProps<"/customers/[id]">) {
  return (
    <RequirePermission permission="customer.read">
      <Suspense fallback={<PageSkeleton />}>
        <Customer params={params} />
      </Suspense>
    </RequirePermission>
  );
}

async function Customer({ params }: Pick<PageProps<"/customers/[id]">, "params">) {
  const user = await requireUser();
  const now = await requestToday();
  const { id } = await params;
  const seesContracts = can(user.role, "contract.read");
  const seesSales = can(user.role, "sales.read");
  const seesInvoices = can(user.role, "invoice.read");
  const [customer, settings, contracts, templates, orders, batches, invoices, trays, chicks] = await Promise.all([
    getCustomer(user.businessId, id),
    readSettings(user.businessId),
    seesContracts ? listContracts(user.businessId, { customerId: id, today: now }) : [],
    seesContracts ? listTemplates(user.businessId) : [],
    seesSales ? listOrders(user.businessId, { customerId: id }) : [],
    seesSales ? listBatches(user.farmId, now) : [],
    seesInvoices ? listInvoices(user.businessId, { customerId: id, today: now }) : [],
    seesSales ? eggTraysInStock(user.farmId) : 0,
    seesSales ? chicksInStock(user.farmId) : 0,
  ]);
  if (!customer) notFound();
  return (
    <CustomerDetail
      customer={customer}
      defaultTermsDays={settings.paymentTermsDays}
      canWrite={can(user.role, "customer.write")}
    >
      {seesInvoices && (
        <InvoicesList
          invoices={invoices}
          customers={
            customer.status === "active" ? [{ id: customer.id, name: customer.name, email: customer.email }] : []
          }
          customerId={customer.id}
          vatRateBps={settings.vatEnabled ? settings.vatRateBps : null}
          today={now}
          canWrite={can(user.role, "invoice.write")}
          canPay={can(user.role, "payment.write")}
          simulated={paystackMode() === "simulated"}
          showCustomer={false}
        />
      )}
      {seesSales && (
        <OrdersList
          orders={orders}
          customers={customer.status === "active" ? [{ id: customer.id, name: customer.name }] : []}
          customerId={customer.id}
          batches={sellable(batches)}
          eggTrays={Math.max(0, Math.floor(trays))}
          chicksInStock={Math.max(0, chicks)}
          today={now}
          canWrite={can(user.role, "sales.write")}
          showCustomer={false}
        />
      )}
      {seesContracts && !customer.walkIn && (
        <ContractsList
          contracts={contracts}
          customers={customer.status === "active" ? [customer] : []}
          customerId={customer.id}
          templates={templates}
          today={now}
          canWrite={can(user.role, "contract.write")}
          showCustomer={false}
          description="While one runs, their orders use its price."
        />
      )}
      {seesInvoices && (
        <StatementPanel
          customerId={customer.id}
          hasEmail={!!customer.email}
          today={now}
          canSend={can(user.role, "invoice.write")}
        />
      )}
    </CustomerDetail>
  );
}
