// Read by the deploy scripts (yarn db:migrate, yarn db:indexes), outside the app.

/** The branches whose deploys own their database: dev (the dev database) and main (production). */
export const DATA_BRANCHES = ["dev", "main"];

/**
 * Why a deploy must leave the database's data and indexes alone, or null when it may change them.
 * A pull request's preview shares the dev database with dev itself: if its migrations and indexes
 * ran there, dev would be left running older code on data shaped for code it doesn't have yet.
 * They run when the pull request reaches dev.
 */
export function leavesDatabaseAlone(env: Record<string, string | undefined>) {
  if (env.VERCEL_ENV !== "preview") return null;
  const branch = env.VERCEL_GIT_COMMIT_REF ?? "";
  if (DATA_BRANCHES.includes(branch)) return null;
  return `This is a preview of ${branch || "a pull request"}: the shared database changes when it reaches dev.`;
}
