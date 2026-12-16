import { Check, Minus } from "lucide-react";

import { Panel } from "@/components/kit/panel";
import { ADMIN_ACTIONS, ADMIN_ROLE_LABELS, ADMIN_ROLES, canAdmin, PERMISSION_LABELS } from "@/lib/admin/permissions";

/**
 * What each role may do (plan step 7.10), from the one table in src/lib/admin/permissions.ts, so
 * whoever sets a role sees what it gives. A grid on wide screens, a list per role on phones.
 */
export function RolesMatrix() {
  return (
    <div className="space-y-6">
      <Panel
        label="What each role may do"
        title="What each role may do"
        description="A role is set on each person (People tab). Every change any of them makes is in the audit log."
        flush
      >
        <div className="hidden overflow-x-auto lg:block">
          <table className="w-full text-sm">
            <thead className="bg-surface-subtle text-xs text-fg-muted">
              <tr>
                <th scope="col" className="px-5 py-2.5 text-left font-semibold">
                  Can
                </th>
                {ADMIN_ROLES.map((r) => (
                  <th key={r} scope="col" className="px-3 py-2.5 text-center font-semibold">
                    {ADMIN_ROLE_LABELS[r].label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ADMIN_ACTIONS.map((a) => (
                <tr key={a} className="border-t border-line">
                  <th scope="row" className="px-5 py-2.5 text-left font-normal text-fg">
                    {PERMISSION_LABELS[a]}
                  </th>
                  {ADMIN_ROLES.map((r) => (
                    <td key={r} className="px-3 py-2.5 text-center">
                      {canAdmin(r, a) ? (
                        <Check className="mx-auto size-4 text-success" aria-label="Yes" />
                      ) : (
                        <Minus className="mx-auto size-4 text-fg-subtle" aria-label="No" />
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <ul className="divide-y divide-line lg:hidden">
          {ADMIN_ROLES.map((r) => (
            <li key={r} className="space-y-2 px-5 py-4 text-sm">
              <p>
                <span className="block font-semibold text-fg">{ADMIN_ROLE_LABELS[r].label}</span>
                <span className="block text-fg-muted">{ADMIN_ROLE_LABELS[r].about}</span>
              </p>
              <ul aria-label={`${ADMIN_ROLE_LABELS[r].label} can`} className="list-disc space-y-0.5 pl-5 text-fg">
                {ADMIN_ACTIONS.filter((a) => canAdmin(r, a)).map((a) => (
                  <li key={a}>{PERMISSION_LABELS[a]}</li>
                ))}
              </ul>
            </li>
          ))}
        </ul>
      </Panel>
      <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {ADMIN_ROLES.map((r) => (
          <div key={r} className="rounded-xl border border-line bg-surface px-4 py-3 text-sm">
            <dt className="font-semibold text-fg">{ADMIN_ROLE_LABELS[r].label}</dt>
            <dd className="text-fg-muted">{ADMIN_ROLE_LABELS[r].about}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
