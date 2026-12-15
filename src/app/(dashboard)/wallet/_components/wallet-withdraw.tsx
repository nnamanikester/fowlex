"use client";

import { useRouter } from "next/navigation";

import { WithdrawSection } from "@/components/wallet/withdraw-section";

/** The withdraw part of the wallet page; the figures above it refresh when money moves. */
export function WalletWithdraw() {
  const router = useRouter();
  return <WithdrawSection onMoved={() => router.refresh()} />;
}
