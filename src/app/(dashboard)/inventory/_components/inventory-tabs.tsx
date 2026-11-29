import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * Inventory's sections: the analysis, the stock (used up) as cards, and equipment (lasts years,
 * and is money: only for those who see it).
 */
export function InventoryTabs({
  current,
  equipment = true,
}: {
  current: "analytics" | "stock" | "equipment";
  equipment?: boolean;
}) {
  const tabs = [
    ["analytics", "Analytics", "/inventory"],
    ["stock", "Stock", "/inventory?view=stock"],
    ...(equipment ? [["equipment", "Equipment", "/inventory/equipment"]] : []),
  ] as const;
  return (
    <nav aria-label="Inventory sections" className="-mx-4 flex gap-1 border-b border-line px-4 md:mx-0 md:px-0">
      {tabs.map(([id, label, href]) => (
        <Link
          key={id}
          href={href}
          scroll={false}
          aria-current={current === id ? "page" : undefined}
          className={cn(
            "focus-ring -mb-px border-b-2 px-3 py-2.5 text-sm font-semibold",
            current === id ? "border-brand text-fg" : "border-transparent text-fg-muted hover:text-fg",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
