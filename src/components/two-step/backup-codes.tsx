"use client";

import * as React from "react";

import { CopyButton } from "@/components/kit/copy-button";
import { Button } from "@/components/ui/button";

/**
 * Backup codes, shown once: each signs in once instead of a code or passkey, for a lost phone.
 * Only their hashes are kept, so this is the one time they can be read.
 */
export function BackupCodes({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-base font-bold text-fg-heading">Save your backup codes</h3>
        <p className="mt-1 text-sm text-fg-muted">
          If you lose your phone, each of these signs you in once. This is the only time they&apos;re shown: keep them
          in your password manager or somewhere safe on paper.
        </p>
      </div>
      <div className="relative rounded-xl border border-line bg-surface-subtle p-4">
        <ul aria-label="Backup codes" className="grid grid-cols-2 gap-x-6 gap-y-2 font-mono text-sm text-fg">
          {codes.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <CopyButton value={codes.join("\n")} label="Copy all codes" className="absolute right-2 top-2" />
      </div>
      <Button type="button" onClick={onDone}>
        I&apos;ve saved them
      </Button>
    </div>
  );
}
