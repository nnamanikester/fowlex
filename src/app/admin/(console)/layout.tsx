import { Suspense } from "react";
import Image from "next/image";
import Link from "next/link";
import { connection } from "next/server";

import { AdminBadge, AdminStripe } from "../_components/admin-badge";
import { SignOutButton } from "../_components/sign-out-button";
import { requireAdminPage } from "@/lib/admin/guard";

/** Every signed-in console page: the violet stripe, the logo with its Admin badge, who's signed in. */
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <AdminStripe />
      <header className="flex h-header shrink-0 items-center gap-3 border-b border-line px-4 md:px-8">
        <Link href="/" className="focus-ring flex items-center gap-3 rounded-md" aria-label="Fowlex Admin home">
          <Image src="/brand/fowlex-icon-color.svg" alt="" width={30} height={30} className="dark:hidden" />
          <Image src="/brand/fowlex-icon-reverse.svg" alt="" width={30} height={30} className="hidden dark:block" />
          <AdminBadge />
        </Link>
        <Suspense>
          <Who />
        </Suspense>
      </header>
      <main id="main" className="mx-auto w-full max-w-[72rem] flex-1 px-4 pb-16 pt-6 md:px-8 md:pt-8">
        {children}
      </main>
    </div>
  );
}

async function Who() {
  await connection();
  const admin = await requireAdminPage();
  return (
    <div className="ml-auto flex min-w-0 items-center gap-3">
      <span className="hidden truncate text-sm text-fg-muted sm:block">{admin.name}</span>
      <SignOutButton />
    </div>
  );
}
