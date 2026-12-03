import Link from "next/link";

import { cn } from "@/lib/utils";

/**
 * The Expenses pages: the analysis, every expense, and the categories and budgets they're counted
 * against. The period in the address carries between the first two.
 */
export function ExpensesTabs({
  current,
  query = {},
}: {
  current: "analytics" | "list" | "categories";
  query?: Record<string, string | string[] | undefined>;
}) {
  const keep = (view?: string) => {
    const params = new URLSearchParams();
    // The period, and its days when they were chosen.
    for (const key of ["period", "from", "to"]) {
      const value = query[key];
      if (typeof value === "string") params.set(key, value);
    }
    if (view) params.set("view", view);
    const s = params.toString();
    return s ? `/expenses?${s}` : "/expenses";
  };
  return (
    <nav
      aria-label="Expenses sections"
      className="-mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-line px-4 md:mx-0 md:px-0"
    >
      {(
        [
          ["analytics", "Analytics", keep()],
          ["list", "Expenses", keep("list")],
          ["categories", "Categories and budgets", "/expenses/categories"],
        ] as const
      ).map(([id, label, href]) => (
        <Link
          key={id}
          href={href}
          scroll={false}
          aria-current={current === id ? "page" : undefined}
          className={cn(
            "focus-ring -mb-px shrink-0 whitespace-nowrap border-b-2 px-3 py-2.5 text-sm font-semibold",
            current === id ? "border-brand text-fg" : "border-transparent text-fg-muted hover:text-fg",
          )}
        >
          {label}
        </Link>
      ))}
    </nav>
  );
}
