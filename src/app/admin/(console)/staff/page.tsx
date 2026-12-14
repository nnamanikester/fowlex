import type { Metadata } from "next";

import { StaffManager } from "./_components/staff-manager";
import { Allowed } from "../../_components/coming-soon";

export const metadata: Metadata = { title: "Staff" };

/** Fowlex's own staff: who can sign in to the console, and as what. */
export default function StaffPage() {
  return (
    <Allowed href="/staff">
      <StaffManager />
    </Allowed>
  );
}
