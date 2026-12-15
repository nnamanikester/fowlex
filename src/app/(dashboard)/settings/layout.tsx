import { SettingsNav } from "./_components/settings-nav";
import { RequirePermission } from "../_components/require-permission";
import { PathHelpLink } from "@/components/help/help-link";
import { PageHeader } from "@/components/kit";

/** Settings is for owners: the business's details, its farms, who can sign in, and the audit log. */
export default function SettingsLayout({ children }: LayoutProps<"/settings">) {
  return (
    <RequirePermission permission="settings.manage">
      <PageHeader
        help={<PathHelpLink className="pt-1" />}
        title="Settings"
        description="Business details, your colours, farms, invoice numbering, approval limits and who can sign in."
      />
      <SettingsNav />
      {children}
    </RequirePermission>
  );
}
