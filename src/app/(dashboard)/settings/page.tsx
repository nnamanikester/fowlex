import { Suspense } from "react";
import type { Metadata } from "next";

import { GeneralPart } from "./_components/general-part";
import { Part } from "@/components/kit";
import { PageSkeleton } from "../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <Suspense fallback={<PageSkeleton title={false} cards={0} />}>
      <General />
    </Suspense>
  );
}

async function General() {
  const user = await requireUser();
  return (
    <Part fallback={<PageSkeleton title={false} cards={0} />} label="The business settings">
      <GeneralPart user={user} />
    </Part>
  );
}
