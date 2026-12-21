import { Providers } from "@/providers";

/** The app's client-side shared state (theme, server state, toasts, the offline notice), kept off the marketing site. */
export default function Layout({ children }: { children: React.ReactNode }) {
  return <Providers>{children}</Providers>;
}
