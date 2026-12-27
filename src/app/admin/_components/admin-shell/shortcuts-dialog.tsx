"use client";

import * as React from "react";
import { adminNavFor } from "../admin-nav";
import { MenuKey } from "@/components/shell/command-menu";
import { useModKey } from "@/components/shell/shell-context";
import { Modal } from "@/components/ui/modal";
import { type AdminRole } from "@/lib/admin/permissions";

/** Every shortcut, on `?`: the keys that move around, and G then a letter for each page the role sees. */
export function ShortcutsDialog({ role, open, onClose }: { role: AdminRole; open: boolean; onClose: () => void }) {
  const mod = useModKey();
  const general: [React.ReactNode, string][] = [
    [
      <>
        <MenuKey>{mod}</MenuKey> <MenuKey>K</MenuKey>
      </>,
      "Search or jump to",
    ],
    [<MenuKey key="/">/</MenuKey>, "Search"],
    [<MenuKey key="[">[</MenuKey>, "Fold or unfold the sidebar"],
    [<MenuKey key="?">?</MenuKey>, "These shortcuts"],
    [<MenuKey key="esc">esc</MenuKey>, "Close what's open"],
  ];
  return (
    <Modal open={open} onClose={onClose} title="Keyboard shortcuts">
      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-label="Everywhere">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">Everywhere</h3>
          <dl className="space-y-2 text-sm">
            {general.map(([keys, what]) => (
              <div key={what} className="flex items-center justify-between gap-3">
                <dt className="text-fg">{what}</dt>
                <dd className="flex shrink-0 gap-1">{keys}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section aria-label="Go to">
          <h3 className="mb-2 text-xs font-bold uppercase tracking-[0.12em] text-fg-subtle">Go to</h3>
          <dl className="space-y-2 text-sm">
            {adminNavFor(role).map((item) => (
              <div key={item.href} className="flex items-center justify-between gap-3">
                <dt className="text-fg">{item.label}</dt>
                <dd className="flex shrink-0 gap-1">
                  <MenuKey>G</MenuKey> <MenuKey>{item.key.toUpperCase()}</MenuKey>
                </dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </Modal>
  );
}
