"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import {
  ClipboardPen,
  FileSignature,
  LogOut,
  Monitor,
  Moon,
  Plus,
  ReceiptText,
  Sun,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import { useTheme } from "next-themes";

import { BatchTile, useOpenBatch } from "./batch-switcher";
import { type Command, CommandMenu } from "./command-menu";
import { navFor } from "./nav";
import { useSignOut } from "./use-sign-out";
import { type AddKind, useFlows } from "@/components/flow/frame";
import { useWorkspace } from "@/lib/workspace";

/**
 * Everything in one place, from the keyboard: pages, the common actions (log today, start a batch,
 * and, opening over the page itself, record an expense, write an invoice or a contract), other
 * batches and the theme. Type to filter, arrows to move,
 * Enter to go. The frame is the shared CommandMenu.
 */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const commands = useCommands(onClose);
  return <CommandMenu open={open} onClose={onClose} commands={commands} />;
}

function useCommands(close: () => void): Command[] {
  const router = useRouter();
  const { me, can, batches, batch } = useWorkspace();
  const openBatch = useOpenBatch();
  const { setTheme } = useTheme();
  const signOut = useSignOut();
  const flows = useFlows();

  const go = (href: string) => () => {
    close();
    router.push(href);
  };
  const act = (fn: () => void) => () => {
    close();
    fn();
  };
  const icon = (Icon: LucideIcon) => <Icon />;

  const commands: Command[] = navFor(me.role)
    .flatMap((g) => g.items)
    .map((item) => ({
      id: `go-${item.href}`,
      group: "Go to",
      label: item.label,
      hint: `G ${item.key.toUpperCase()}`,
      icon: icon(item.icon),
      keywords: item.keywords,
      run: go(item.href),
    }));

  // The things people do every day. Each page opens its form from ?new=1 once it is built.
  const actions: [boolean, Omit<Command, "group" | "run"> & { href: string }][] = [
    [
      can("log.write"),
      {
        id: "log-today",
        label: "Log today's numbers",
        icon: icon(ClipboardPen),
        keywords: "deaths feed record daily",
        href: "/log",
      },
    ],
    [
      can("batch.write"),
      { id: "new-batch", label: "New batch", icon: icon(Plus), keywords: "start place chicks", href: "/batches?new=1" },
    ],
  ];
  for (const [allowed, { href, ...command }] of actions)
    if (allowed) commands.push({ ...command, group: "Actions", run: go(href) });

  // Flows that open right here, over the page, and come back to it when done (the flow host). The
  // batch in view is the expense's batch to start with.
  const flowsHere: [AddKind, Omit<Command, "group" | "run">, Record<string, unknown>][] = [
    [
      "expense",
      { id: "new-expense", label: "Record an expense", icon: icon(Wallet), keywords: "spend money receipt cost buy" },
      { defaults: batch ? { batchId: batch.id } : {} },
    ],
    [
      "invoice",
      { id: "new-invoice", label: "Write an invoice", icon: icon(ReceiptText), keywords: "bill customer new invoice" },
      {},
    ],
    [
      "contract",
      {
        id: "new-contract",
        label: "Write a contract",
        icon: icon(FileSignature),
        keywords: "agree price customer start",
      },
      {},
    ],
  ];
  for (const [kind, command, prefill] of flowsHere)
    if (flows.can(kind)) commands.push({ ...command, group: "Actions", run: act(() => flows.open(kind, { prefill })) });

  for (const b of batches)
    if (b.id !== batch?.id)
      commands.push({
        id: `batch-${b.id}`,
        group: "Batches",
        label: `Switch to ${b.code}`,
        hint: b.house,
        icon: <BatchTile code={b.code} size={20} />,
        keywords: "batch switch flock",
        run: act(() => openBatch(b.id)),
      });

  commands.push(
    {
      id: "theme-light",
      group: "Preferences",
      label: "Light theme",
      icon: icon(Sun),
      keywords: "appearance",
      run: act(() => setTheme("light")),
    },
    {
      id: "theme-dark",
      group: "Preferences",
      label: "Dark theme",
      icon: icon(Moon),
      keywords: "appearance",
      run: act(() => setTheme("dark")),
    },
    {
      id: "theme-system",
      group: "Preferences",
      label: "Match my system",
      icon: icon(Monitor),
      keywords: "appearance theme",
      run: act(() => setTheme("system")),
    },
    {
      id: "sign-out",
      group: "Account",
      label: "Sign out",
      icon: icon(LogOut),
      keywords: "log out leave",
      run: act(() => void signOut()),
    },
  );
  return commands;
}
