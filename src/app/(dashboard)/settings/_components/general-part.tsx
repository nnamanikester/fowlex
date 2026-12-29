import { BusinessSettings } from "./business-settings";
import { ExportPanel } from "./export-panel";
import type { CurrentUser } from "@/lib/auth/current-user";
import { loadSettings } from "@/lib/page-data";

/** The business's settings and its export (a part, 17.10). */
export async function GeneralPart({ user }: { user: CurrentUser }) {
  return (
    <div className="space-y-6">
      <BusinessSettings initial={await loadSettings(user.businessId)} />
      <ExportPanel />
    </div>
  );
}
