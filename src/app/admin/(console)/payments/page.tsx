import type { Metadata } from "next";

import { ComingSoon } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Payments" };

export default function PaymentsPage() {
  return <ComingSoon href="/payments" />;
}
