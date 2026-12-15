import {
  ChartColumn,
  ClipboardPen,
  CreditCard,
  HandCoins,
  Landmark,
  type LucideIcon,
  ReceiptText,
  Rocket,
  Settings,
  ShoppingCart,
  Users,
  Warehouse,
} from "lucide-react";

import type { HelpCategory } from "@/lib/help/catalog";
import { cn } from "@/lib/utils";

/** Each category's icon: the same as its pages' in the sidebar, where it has one. */
export const CATEGORY_ICONS: Record<HelpCategory, LucideIcon> = {
  "getting-started": Rocket,
  "daily-log": ClipboardPen,
  stock: Warehouse,
  selling: ShoppingCart,
  invoices: ReceiptText,
  payments: Landmark,
  payroll: HandCoins,
  reports: ChartColumn,
  billing: CreditCard,
  team: Users,
  settings: Settings,
};

/** A category's icon on a soft brand tile. */
export function CategoryIcon({ category, className }: { category: HelpCategory; className?: string }) {
  const Icon = CATEGORY_ICONS[category] ?? Rocket;
  return (
    <span
      aria-hidden
      className={cn("grid size-10 shrink-0 place-items-center rounded-xl bg-brand-subtle text-brand-fg", className)}
    >
      <Icon className="size-5" />
    </span>
  );
}
