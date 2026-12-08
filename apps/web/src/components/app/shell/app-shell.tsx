"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import { Logo, LogoMark } from "@/components/brand/logo";
import { LocaleSwitcher } from "@/components/shared/locale-switcher";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { useDashboard } from "@/lib/api/hooks";
import type { UserDTO } from "@/lib/api/types";
import { cn } from "@/lib/utils";
import { isTypingTarget } from "../lib/hooks";
import { NAV_ITEMS, isActive, sectionKey, type NavItem } from "./nav";
import { SearchCommand } from "./search-command";
import { SystemStatusIndicator } from "./system-status";
import { UserMenu, useSignOut } from "./user-menu";

function NavLink({ item, pathname, count }: { item: NavItem; pathname: string; count?: number }) {
  const t = useTranslations("app.nav");
  const active = isActive(pathname, item.href);
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "focus-ring flex h-8 items-center gap-2.5 rounded-md px-2.5 text-small font-medium transition-colors duration-150",
        active
          ? "bg-brand-subtle text-brand-subtle-foreground"
          : "text-muted-foreground hover:bg-sidebar-accent hover:text-foreground",
      )}
    >
      <item.icon className="size-4" strokeWidth={1.75} aria-hidden />
      <span className="flex-1 truncate">{t(item.key)}</span>
      {count ? (
        <span className="timestamp" aria-label={t("openCount", { count })}>
          {count}
        </span>
      ) : null}
    </Link>
  );
}

function Sidebar({ user, pathname, openActionItems }: { user: UserDTO; pathname: string; openActionItems?: number }) {
  const t = useTranslations("app.nav");
  const main = NAV_ITEMS.filter((i) => i.key !== "settings");
  const settings = NAV_ITEMS.find((i) => i.key === "settings")!;
  return (
    <aside className="fixed inset-y-0 left-0 z-40 hidden w-(--sidebar-width) flex-col border-r border-sidebar-border bg-sidebar lg:flex">
      <div className="flex h-14 shrink-0 items-center px-4">
        <Link href="/app" className="focus-ring rounded-sm" aria-label={t("home")}>
          <Logo size="sm" />
        </Link>
      </div>
      <div className="px-3 pb-3">
        <Button asChild size="lg" className="w-full justify-start hover:bg-primary/90">
          <Link href="/app/meetings/new">
            <Plus aria-hidden />
            <span className="flex-1 text-left">{t("newMeeting")}</span>
            <kbd className="font-mono text-caption text-primary-foreground/70">N</kbd>
          </Link>
        </Button>
      </div>
      <nav aria-label={t("mainNav")} className="flex flex-1 flex-col gap-0.5 overflow-y-auto px-3">
        {main.map((item) => (
          <NavLink
            key={item.key}
            item={item}
            pathname={pathname}
            count={item.key === "actionItems" ? openActionItems : undefined}
          />
        ))}
        <div className="mt-auto space-y-0.5 pt-3 pb-2">
          <SystemStatusIndicator />
          <NavLink item={settings} pathname={pathname} />
        </div>
      </nav>
      <div className="border-t border-sidebar-border p-2">
        <UserMenu user={user} variant="sidebar" />
      </div>
    </aside>
  );
}

function MobileNav({ pathname, onMore }: { pathname: string; onMore: () => void }) {
  const t = useTranslations("app.nav");
  const [overview, meetings, actions] = NAV_ITEMS;
  const moreActive = isActive(pathname, "/app/analytics") || isActive(pathname, "/app/settings");
  const tab = (item: NavItem, label: string) => {
    const active = isActive(pathname, item.href);
    return (
      <Link
        key={item.key}
        href={item.href}
        aria-current={active ? "page" : undefined}
        className={cn(
          "focus-ring flex min-h-11 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
          active ? "text-primary" : "text-muted-foreground",
        )}
      >
        <item.icon className="size-5" strokeWidth={1.75} aria-hidden />
        {label}
      </Link>
    );
  };
  return (
    <nav
      aria-label={t("mainNav")}
      className="fixed inset-x-0 bottom-0 z-40 grid h-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom))] grid-cols-5 border-t bg-background pb-[env(safe-area-inset-bottom)] lg:hidden"
    >
      {tab(overview!, t("overview"))}
      {tab(meetings!, t("meetings"))}
      <div className="flex items-center justify-center">
        <Link
          href="/app/meetings/new"
          aria-label={t("newMeeting")}
          className="focus-ring flex size-11 items-center justify-center rounded-full bg-primary text-primary-foreground"
        >
          <Plus className="size-5" aria-hidden />
        </Link>
      </div>
      {tab(actions!, t("actionsShort"))}
      <button
        type="button"
        onClick={onMore}
        aria-haspopup="dialog"
        className={cn(
          "focus-ring flex min-h-11 flex-col items-center justify-center gap-0.5 text-[11px] font-medium",
          moreActive ? "text-primary" : "text-muted-foreground",
        )}
      >
        <Menu className="size-5" strokeWidth={1.75} aria-hidden />
        {t("more")}
      </button>
    </nav>
  );
}

function MoreSheet({ open, onOpenChange, pathname }: { open: boolean; onOpenChange: (o: boolean) => void; pathname: string }) {
  const t = useTranslations("app.nav");
  const { signOut, pending } = useSignOut();
  const items = NAV_ITEMS.filter((i) => i.key === "analytics" || i.key === "settings");
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent side="bottom" className="rounded-t-xl pb-[calc(env(safe-area-inset-bottom)+1rem)]">
        <SheetHeader className="pb-0">
          <SheetTitle>{t("more")}</SheetTitle>
          <SheetDescription className="sr-only">{t("moreDescription")}</SheetDescription>
        </SheetHeader>
        <div className="space-y-1 px-4">
          {items.map((item) => {
            const active = isActive(pathname, item.href);
            return (
              <Link
                key={item.key}
                href={item.href}
                onClick={() => onOpenChange(false)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "focus-ring flex h-11 items-center gap-3 rounded-md px-3 text-body font-medium",
                  active ? "bg-brand-subtle text-brand-subtle-foreground" : "hover:bg-accent",
                )}
              >
                <item.icon className="size-5" strokeWidth={1.75} aria-hidden />
                {t(item.key)}
              </Link>
            );
          })}
          <div className="flex h-11 items-center justify-between gap-3 rounded-md px-3">
            <span className="text-body font-medium">{t("language")}</span>
            <LocaleSwitcher variant="full" />
          </div>
          <SystemStatusIndicator className="h-11 px-3 text-body" />
          <button
            type="button"
            onClick={signOut}
            disabled={pending}
            className="focus-ring flex h-11 w-full items-center gap-3 rounded-md px-3 text-body font-medium text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <LogOut className="size-5" strokeWidth={1.75} aria-hidden />
            {pending ? t("signingOut") : t("signOut")}
          </button>
        </div>
      </SheetContent>
    </Sheet>
  );
}

export function AppShell({ user, children }: { user: UserDTO; children: ReactNode }) {
  const t = useTranslations("app.nav");
  const pathname = usePathname();
  const router = useRouter();
  const [searchOpen, setSearchOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const dashboard = useDashboard();
  const openActionItems = dashboard.data?.totals.pendingActionItems;
  const section = sectionKey(pathname);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearchOpen((o) => !o);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || isTypingTarget(e.target)) return;
      if (document.querySelector("[role=dialog]")) return;
      if (e.key === "n" || e.key === "N") {
        if (pathname !== "/app/meetings/new") {
          e.preventDefault();
          router.push("/app/meetings/new");
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pathname, router]);

  return (
    <div className="min-h-dvh">
      <Sidebar user={user} pathname={pathname} openActionItems={openActionItems} />
      <div className="lg:pl-(--sidebar-width)">
        <header className="sticky top-0 z-30 flex h-(--topbar-height) items-center gap-3 border-b bg-background/95 px-2 backdrop-blur-sm md:px-4 lg:px-8">
          <Link href="/app" className="focus-ring flex size-11 items-center justify-center rounded-md lg:hidden" aria-label={t("home")}>
            <LogoMark size={22} />
          </Link>
          <p className="min-w-0 flex-1 truncate text-small font-medium text-muted-foreground lg:text-foreground">
            {t(section)}
          </p>
          <button
            type="button"
            onClick={() => setSearchOpen(true)}
            className="focus-ring hidden h-8 w-64 items-center gap-2 rounded-md border border-input bg-card px-2.5 text-small text-muted-foreground transition-colors hover:border-border-strong md:flex"
          >
            <Search className="size-4" aria-hidden />
            <span className="flex-1 truncate text-left">{t("searchPlaceholder")}</span>
            <kbd className="rounded-sm border px-1 font-mono text-[11px]">⌘K</kbd>
          </button>
          <Button
            variant="ghost"
            size="icon-lg"
            className="size-11 md:hidden"
            onClick={() => setSearchOpen(true)}
            aria-label={t("search")}
          >
            <Search aria-hidden />
          </Button>
          <LocaleSwitcher className="hidden md:inline-flex" />
          <div className="lg:hidden">
            <UserMenu user={user} variant="avatar" />
          </div>
        </header>
        <main
          id="main"
          tabIndex={-1}
          className="px-4 py-6 pb-[calc(var(--mobile-nav-height)+env(safe-area-inset-bottom)+1.5rem)] outline-none md:px-6 lg:px-8 lg:py-8"
        >
          {children}
        </main>
      </div>
      <MobileNav pathname={pathname} onMore={() => setMoreOpen(true)} />
      <MoreSheet open={moreOpen} onOpenChange={setMoreOpen} pathname={pathname} />
      {searchOpen ? <SearchCommand open={searchOpen} onOpenChange={setSearchOpen} /> : null}
    </div>
  );
}

