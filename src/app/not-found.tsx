import Link from "next/link";
import { SearchX } from "lucide-react";

import { EmptyState } from "@/components/kit/empty-state";
import { buttonClasses } from "@/components/ui/button-classes";

/** A link to something that isn't there (removed, or mistyped). */
export default function NotFound() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4">
      <EmptyState
        icon={<SearchX />}
        title="We couldn't find that page"
        description="It may have been removed, or the link is wrong."
        action={
          // Drawn on the server like the kit's LinkButton, so this screen ships no script: it sits
          // with the root layout, under every page (the marketing site's too).
          <Link href="/" className={buttonClasses({})}>
            <span className="inline-flex items-center gap-2">Go home</span>
          </Link>
        }
      />
    </main>
  );
}
