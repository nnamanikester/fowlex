// The app's own frame, drawn small: the phone's top bar and tab bar, and the desktop's sidebar.
import { Bell, Bird, CircleHelp, ClipboardPenLine, Ellipsis, House, Menu, Package, Search } from "lucide-react";

import { BrandMark } from "./mark";

const TABS = [
  { key: "overview", label: "Overview", Icon: House },
  { key: "batches", label: "Batches", Icon: Bird },
  { key: "log", label: "Daily log", Icon: ClipboardPenLine },
  { key: "inventory", label: "Inventory", Icon: Package },
  { key: "more", label: "More", Icon: Ellipsis },
] as const;

export type Tab = (typeof TABS)[number]["key"];

export function TopBar({ title }: { title: string }) {
  return (
    <div className="vk-topbar">
      <Menu />
      <b>{title}</b>
      <span className="vk-topbar-icons">
        <Search />
        <CircleHelp />
        <Bell />
      </span>
    </div>
  );
}

export function TabBar({ active }: { active: Tab }) {
  return (
    <nav className="vk-tabbar">
      {TABS.map(({ key, label, Icon }) => (
        <span key={key} data-active={key === active ? "" : undefined}>
          <Icon />
          {label}
        </span>
      ))}
    </nav>
  );
}

const SIDE = ["Overview", "Batches", "Daily log", "Inventory", "Customers", "Sales", "Invoices", "Wallet"] as const;

export function Sidebar({ active }: { active: (typeof SIDE)[number] }) {
  return (
    <aside className="vk-sidebar">
      <BrandMark />
      <div className="vk-side-batch">
        <span>05</span>
        <div>
          <b>B-2026-05</b>
          <small>Day 26 · House A</small>
        </div>
      </div>
      {SIDE.map((s) => (
        <span key={s} className="vk-side-item" data-active={s === active ? "" : undefined}>
          {s}
        </span>
      ))}
    </aside>
  );
}
