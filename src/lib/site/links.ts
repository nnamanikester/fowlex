/** The app (app.fowlex.com, or dev's), where the site's sign-in and sign-up buttons lead. */
export const appUrl = (path = "/") => `${(process.env.APP_URL ?? "https://app.fowlex.com").replace(/\/$/, "")}${path}`;
