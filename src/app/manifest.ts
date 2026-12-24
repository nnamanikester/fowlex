import type { MetadataRoute } from "next";

/** Fowlex as an app on the phone: added to the home screen, it opens full screen like one. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Fowlex",
    short_name: "Fowlex",
    description: "Run the farm: batches, daily logs, stock, sales and money, even with little signal.",
    // Each person's own home page (src/proxy.ts): Today for owners and managers, the log for staff.
    start_url: "/start",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#f8f4ed",
    theme_color: "#f8f4ed",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
