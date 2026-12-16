import { Suspense } from "react";
import { connection } from "next/server";

import { AdminStripe } from "../_components/admin-badge";
import { AdminShell } from "../_components/admin-shell";
import { requireAdminPage } from "@/lib/admin/guard";
import { walletMode } from "@/lib/wallets/mode";

/**
 * Every signed-in console page sits in the admin shell. Who is signed in is read per request, so
 * it streams in behind Suspense; the violet stripe shows meanwhile.
 */
export default function ConsoleLayout({ children }: { children: React.ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-dvh bg-canvas">
          <AdminStripe />
        </div>
      }
    >
      <SignedIn>{children}</SignedIn>
    </Suspense>
  );
}

async function SignedIn({ children }: { children: React.ReactNode }) {
  await connection();
  const { name, email, role } = await requireAdminPage();
  return (
    <AdminShell admin={{ name, email, role }} mode={walletMode()}>
      {children}
    </AdminShell>
  );
}
