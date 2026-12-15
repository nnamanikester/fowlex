import { Suspense } from "react";
import type { Metadata } from "next";

import { SupportThread } from "../_components/support-thread";
import { Allowed } from "../../../_components/coming-soon";

export const metadata: Metadata = { title: "Support" };

/** One message from a business, its thread and the reply box. */
export default function SupportThreadPage({ params }: PageProps<"/admin/support/[id]">) {
  return (
    <Allowed href="/support">
      <Suspense>
        <Thread params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Thread({ params }: Pick<PageProps<"/admin/support/[id]">, "params">) {
  const { id } = await params;
  return <SupportThread id={id} />;
}
