import { Suspense } from "react";
import type { Metadata } from "next";

import { PageSkeleton } from "../_components/require-permission";
import { HelpHome } from "@/components/help/help-home";
import { HomeScreenRow } from "@/components/install/home-screen-row";
import { StillStuck } from "@/components/help/my-messages";
import { requireUser } from "@/lib/auth/current-user";
import { publishedGuides } from "@/lib/help/service";

export const metadata: Metadata = { title: "Help" };

/**
 * The help centre: search, popular guides and topics, for every signed-in role. Guides are read
 * fresh on each visit (never cached), so a guide fixed in the console shows at once.
 */
export default function HelpPage({ searchParams }: PageProps<"/help">) {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <Help searchParams={searchParams} />
    </Suspense>
  );
}

async function Help({ searchParams }: Pick<PageProps<"/help">, "searchParams">) {
  const [{ q }, user] = await Promise.all([searchParams, requireUser()]);
  const guides = await publishedGuides(user);
  return (
    <HelpHome
      guides={guides}
      initialQuery={typeof q === "string" ? q.slice(0, 100) : ""}
      contact={
        <>
          {/* On a phone that hasn't got it: the same steps as the nudge, any time. */}
          <HomeScreenRow />
          <StillStuck from="/help" />
        </>
      }
    />
  );
}
