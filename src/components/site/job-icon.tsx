import { Bird, ChartColumn, Egg, ReceiptText, Thermometer, Users, Wallet, Warehouse } from "lucide-react";

const ICONS = {
  broilers: Bird,
  "stock-feed": Warehouse,
  "sales-invoices": ReceiptText,
  "payments-wallet": Wallet,
  "staff-payroll": Users,
  reports: ChartColumn,
  layers: Egg,
  hatchery: Thermometer,
} as const;

/** A job's icon, drawn on the server (no script). */
export function JobIcon({ slug, className = "s-job-icon" }: { slug: string; className?: string }) {
  const Icon = ICONS[slug as keyof typeof ICONS] ?? Bird;
  return (
    <span className={className} aria-hidden>
      <Icon />
    </span>
  );
}
