import type { Metadata } from "next";
import { Providers } from "@/providers";

/**
 * The admin console, served only on its own host (admin.fowlex.com; see src/proxy.ts): the browser
 * shows /x, the app serves /admin/x. Never indexed.
 */
export const metadata: Metadata = {
  title: { default: "Fowlex Admin", template: "%s · Fowlex Admin" },
  robots: { index: false, follow: false },
};

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return <Providers>{children}</Providers>;
}
