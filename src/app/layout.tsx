import type { Metadata, Viewport } from "next";
import { Geist_Mono, Urbanist } from "next/font/google";

import "./globals.css";

/** The Pickriders pair: Urbanist for the interface (tabular figures for money), Geist Mono for codes. */
const urbanist = Urbanist({ subsets: ["latin"], display: "swap", variable: "--font-urbanist" });
// Codes only (invoice numbers, references): loaded when a page uses it, never preloaded, so pages
// without codes (the marketing site) don't wait for it.
const geistMono = Geist_Mono({ subsets: ["latin"], display: "swap", variable: "--font-geist-mono", preload: false });

export const metadata: Metadata = {
  title: { default: "Fowlex", template: "%s · Fowlex" },
  description: "Birds, feed, money and people: a poultry business in one place.",
  applicationName: "Fowlex",
  // Added to an iPhone's home screen, it opens full screen as "Fowlex". The status bar keeps its
  // own bar ("default"): coloured by the theme colour below, light or dark, with readable text in
  // both. The icon is src/app/apple-icon.png (180×180, no transparency: iOS fills that with black).
  appleWebApp: { capable: true, title: "Fowlex", statusBarStyle: "default" },
};

export const viewport: Viewport = {
  // Edge to edge on phones with a notch or a home bar: the shell pads itself with the safe areas.
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8f4ed" },
    { media: "(prefers-color-scheme: dark)", color: "#0a1317" },
  ],
};

/**
 * The frame every page shares: fonts and the document. The app's client-side providers (theme,
 * server state, toasts) are in each of its sections' layouts, so the marketing site (src/app/site)
 * ships none of them.
 */
export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${urbanist.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body>{children}</body>
    </html>
  );
}
