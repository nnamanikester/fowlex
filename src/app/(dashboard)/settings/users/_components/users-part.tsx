import { TeamManager } from "./team-manager";
import type { CurrentUser } from "@/lib/auth/current-user";
import { loadTeam } from "@/lib/page-data";

/** The business's people who sign in, and their invites (a part, 17.10). */
export async function UsersPart({ user }: { user: CurrentUser }) {
  return <TeamManager team={await loadTeam(user)} />;
}
