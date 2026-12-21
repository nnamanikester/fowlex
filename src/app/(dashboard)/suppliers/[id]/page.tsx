import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { SupplierDetail } from "./_components/supplier-detail";
import { PageSkeleton, RequirePermission } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadSuppliers, requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Supplier" };

export default function SupplierPage({ params }: PageProps<"/suppliers/[id]">) {
  return (
    <RequirePermission permission="supplier.read">
      <Suspense fallback={<PageSkeleton />}>
        <Supplier params={params} />
      </Suspense>
    </RequirePermission>
  );
}

async function Supplier({ params }: Pick<PageProps<"/suppliers/[id]">, "params">) {
  const user = await requireUser();
  const now = await requestToday();
  const { id } = await params;
  const [suppliers, expenses, items, batches, categories] = await Promise.all([
    loadSuppliers(user.businessId),
    // This supplier's purchases only.
    can(user.role, "expense.read") ? listExpenses(user.businessId, { supplierId: id }) : Promise.resolve([]),
    loadItems(user.farmId),
    loadBatches(user.farmId),
    loadCategories(user.businessId),
  ]);
  const supplier = suppliers.find((s) => s.id === id);
  if (!supplier) notFound();
  return (
    <SupplierDetail
      supplier={supplier}
      categories={categories}
      expenses={expenses}
      suppliers={suppliers}
      items={items}
      batches={batches.filter((b) => b.phase !== "closed").map((b) => ({ id: b.id, code: b.code }))}
      allBatches={batches.map((b) => ({ id: b.id, code: b.code }))}
      today={now}
      canEdit={can(user.role, "supplier.write")}
      canWrite={can(user.role, "expense.write")}
      canPay={can(user.role, "payout.send")}
      canApprove={can(user.role, "expense.approve")}
    />
  );
}
