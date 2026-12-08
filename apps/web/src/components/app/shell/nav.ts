import { AudioLines, ChartNoAxesColumn, LayoutGrid, ListChecks, Settings, type LucideIcon } from "lucide-react";

export type NavKey = "overview" | "meetings" | "actionItems" | "analytics" | "settings";

export interface NavItem {
  key: NavKey;
  href: string;
  icon: LucideIcon;
}

export const NAV_ITEMS: NavItem[] = [
  { key: "overview", href: "/app", icon: LayoutGrid },
  { key: "meetings", href: "/app/meetings", icon: AudioLines },
  { key: "actionItems", href: "/app/action-items", icon: ListChecks },
  { key: "analytics", href: "/app/analytics", icon: ChartNoAxesColumn },
  { key: "settings", href: "/app/settings", icon: Settings },
];

export function isActive(pathname: string, href: string): boolean {
  if (href === "/app") return pathname === "/app";
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Section title for the top bar. */
export function sectionKey(pathname: string): NavKey | "newMeeting" | "meeting" {
  if (pathname === "/app/meetings/new") return "newMeeting";
  if (pathname.startsWith("/app/meetings/")) return "meeting";
  const match = [...NAV_ITEMS].reverse().find((i) => isActive(pathname, i.href));
  return match?.key ?? "overview";
}
