import { StaffPasskeys } from "./staff-passkeys";
import { AuthenticatorPanel } from "./staff-account";
import { DevicesPanel } from "@/components/two-step/devices-panel";
import { adminDevicesOf } from "@/lib/admin/devices";
import type { AdminUser } from "@/lib/admin/guard";
import { staffSecurity } from "@/lib/admin/passkeys";

/** A staff member's sign-in methods and devices, each loading on its own (17.12). */
export async function SignInPart({ admin }: { admin: AdminUser }) {
  const security = await staffSecurity(admin);
  return (
    <>
      <StaffPasskeys data={security} />
      <AuthenticatorPanel on={security.authenticator} recoveryCodesLeft={security.recoveryCodesLeft} />
    </>
  );
}

export async function DevicesPart({ admin, sessionId }: { admin: AdminUser; sessionId?: string }) {
  return (
    <DevicesPanel
      devices={await adminDevicesOf(admin.id, sessionId)}
      base="/api/me/devices"
      description="Every browser signed in to the console as you."
    />
  );
}
