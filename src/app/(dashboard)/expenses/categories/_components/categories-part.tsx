import { CategoriesBoard } from "./categories-board";
import { can } from "@/lib/auth/permissions";
import { listExpenses } from "@/lib/expenses/service";
import { loadCategories } from "@/lib/page-data";
import type { CurrentUser } from "@/lib/auth/current-user";

/** The categories with their budgets, against this month's spending (a part, 17.8). */
export async function CategoriesPart({ user, now }: { user: CurrentUser; now: string }) {
  // This month's spending is all the budgets need.
  const [categories, expenses] = await Promise.all([
    loadCategories(user.businessId),
    listExpenses(user.businessId, { from: `${now.slice(0, 7)}-01`, to: now }),
  ]);
  return (
    <CategoriesBoard
      categories={categories}
      expenses={expenses}
      today={now}
      canManage={can(user.role, "settings.manage")}
    />
  );
}
