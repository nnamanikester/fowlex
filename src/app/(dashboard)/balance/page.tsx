import { redirect } from "next/navigation";

/**
 * The farm's Paystack balance page is gone: Fowlex's Paystack is the platform's (the console's
 * Treasury page), and a farm's money is its wallet. Old links and bookmarks land on the wallet page.
 */
export default function BalancePage() {
  redirect("/wallet");
}
