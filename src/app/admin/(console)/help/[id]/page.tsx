import { Suspense } from "react";
import type { Metadata } from "next";

import { HelpEditor } from "../_components/help-editor";
import { Allowed } from "../../../_components/coming-soon";

export const metadata: Metadata = { title: "Help" };

/** One guide in the editor; `new` writes a new one. */
export default function HelpArticlePage({ params }: PageProps<"/admin/help/[id]">) {
  return (
    <Allowed href="/help">
      <Suspense>
        <Editor params={params} />
      </Suspense>
    </Allowed>
  );
}

async function Editor({ params }: Pick<PageProps<"/admin/help/[id]">, "params">) {
  const { id } = await params;
  return <HelpEditor id={id} />;
}
