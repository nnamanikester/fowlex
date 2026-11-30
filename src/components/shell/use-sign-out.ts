"use client";

import { useRouter } from "next/navigation";
import { toast } from "sonner";

import { forgetOfflinePages } from "@/components/offline-ready";
import { authRequest } from "@/lib/auth/client";

/** Signs out of this browser and lands on the sign-in page, saying so while it happens. */
export function useSignOut() {
  const router = useRouter();
  return async () => {
    const id = toast.loading("Signing out…");
    await authRequest("/api/auth/session", "DELETE").catch(() => undefined);
    await forgetOfflinePages();
    router.replace("/auth/login?reason=signed_out");
    router.refresh();
    toast.dismiss(id);
  };
}
