import { redirect } from "next/navigation";

/**
 * The farm's Paystack balance page is gone: Fowlex's Paystack is the platform's (the console's
 * Treasury page), and a farm's money is its wallet, on Finance until the wallet page (5.9) comes.
 * Old links and bookmarks land there.
 */
export default function BalancePage() {
  redirect("/finance");
}
