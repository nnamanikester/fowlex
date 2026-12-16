import type { Metadata } from "next";

import { StaffDetailView } from "../_components/staff-detail";
import { Allowed } from "../../../_components/coming-soon";

export const metadata: Metadata = { title: "Staff" };

/** One member of Fowlex's staff: who, what their role lets them do, and what they did lately. */
export default async function StaffMemberPage({ params }: PageProps<"/admin/staff/[id]">) {
  const { id } = await params;
  return (
    <Allowed href="/staff">
      <StaffDetailView id={id} />
    </Allowed>
  );
}
