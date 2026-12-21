/** The app (app.fowlex.com, or dev's), where the site's sign-in and sign-up buttons lead. */
export const appUrl = (path = "/") => `${(process.env.APP_URL ?? "https://app.fowlex.com").replace(/\/$/, "")}${path}`;

export type SignUpInterval = "monthly" | "yearly";

/**
 * Sign-up (6.1), with the plan and interval chosen when the button is for one. Without a plan,
 * sign-up asks about the farm first and offers the plan that fits (`bestFor`).
 */
export function signUpUrl(choice?: { plan: string; interval: SignUpInterval }) {
  if (!choice) return appUrl("/auth/signup");
  const query = new URLSearchParams({ plan: choice.plan, interval: choice.interval });
  return appUrl(`/auth/signup?${query}`);
}
