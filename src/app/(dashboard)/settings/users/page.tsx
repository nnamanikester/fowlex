import { Suspense } from "react";
import type { Metadata } from "next";

import { UsersPart } from "./_components/users-part";
import { Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Users" };

export default function UsersPage() {
  return (
    <Suspense fallback={<TableSkeleton rows={4} />}>
      <Users />
    </Suspense>
  );
}

async function Users() {
  const user = await requireUser();
  return (
    <Part fallback={<TableSkeleton rows={4} />} label="The team">
      <UsersPart user={user} />
    </Part>
  );
}
