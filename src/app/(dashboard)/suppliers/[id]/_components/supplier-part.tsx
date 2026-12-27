import { notFound } from "next/navigation";

import { SupplierDetail } from "./supplier-detail";
import type { CurrentUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { listExpenses } from "@/lib/expenses/service";
import { loadBatches, loadCategories, loadItems, loadSuppliers } from "@/lib/page-data";

/** One supplier (a part, 17.5): what the farm bought from them and owes, and buying more. */
export async function SupplierPart({ user, id, today }: { user: CurrentUser; id: string; today: string }) {
  const [suppliers, expenses, items, batches, categories] = await Promise.all([
    loadSuppliers(user.businessId),
    // This supplier's purchases only.
    can(user.role, "expense.read") ? listExpenses(user.businessId, { supplierId: id }) : [],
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
      today={today}
      canEdit={can(user.role, "supplier.write")}
      canWrite={can(user.role, "expense.write")}
      canPay={can(user.role, "payout.send")}
      canApprove={can(user.role, "expense.approve")}
    />
  );
}
