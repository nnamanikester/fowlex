import Image from "next/image";

import { LinkButton } from "@/components/ui/button";
import { appUrl } from "@/lib/site/links";

/** fowlex.com's home, until the site's own pages arrive (9.2): what Fowlex is, and the way in. */
export default function SiteHome() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 py-16">
      <div className="grid max-w-lg justify-items-center gap-6 text-center">
        <Image
          src="/brand/fowlex-logo-horizontal-color.svg"
          alt="Fowlex"
          width={180}
          height={48}
          priority
          className="dark:hidden"
        />
        <Image
          src="/brand/fowlex-logo-horizontal-reverse.svg"
          alt="Fowlex"
          width={180}
          height={48}
          priority
          className="hidden dark:block"
        />
        <h1 className="text-3xl font-bold text-balance text-fg-heading">Run your poultry business in one place</h1>
        <p className="text-fg-muted">
          Birds, feed, eggs, sales, money and people, recorded as the day goes, on any phone.
        </p>
        <div className="flex flex-wrap justify-center gap-3">
          <LinkButton href={appUrl("/auth/signup")}>Start free</LinkButton>
          <LinkButton href={appUrl("/auth/login")} variant="secondary">
            Sign in
          </LinkButton>
        </div>
      </div>
    </main>
  );
}
