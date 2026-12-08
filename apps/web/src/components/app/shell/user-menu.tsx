"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronsUpDown, Languages, LogOut, Settings } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { UI_LOCALES, type UiLocale } from "@speaklyt/shared";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLogout, useMe, useSetLocale } from "@/lib/api/hooks";
import type { UserDTO } from "@/lib/api/types";
import { cn } from "@/lib/utils";

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length >= 2 ? [parts[0]![0], parts[parts.length - 1]![0]] : [parts[0]?.[0], parts[0]?.[1]];
  return letters.filter(Boolean).join("").toLocaleUpperCase() || "?";
}

export function UserAvatar({ user, className }: { user: Pick<UserDTO, "name" | "avatarUrl">; className?: string }) {
  return (
    <Avatar className={cn("size-7", className)}>
      {user.avatarUrl ? <AvatarImage src={user.avatarUrl} alt="" /> : null}
      <AvatarFallback className="bg-brand-subtle text-caption font-medium text-brand-subtle-foreground">
        {initials(user.name)}
      </AvatarFallback>
    </Avatar>
  );
}

/** Signs out, then goes to /login. */
export function useSignOut() {
  const logout = useLogout();
  const router = useRouter();
  const t = useTranslations("app.nav");
  const signOut = () =>
    logout.mutate(undefined, {
      onSuccess: () => {
        router.replace("/login");
        router.refresh();
      },
      onError: () => toast.error(t("signOutFailed")),
    });
  return { signOut, pending: logout.isPending };
}

/**
 * Account menu. `variant="sidebar"` shows name + workspace (desktop sidebar
 * footer); `variant="avatar"` is the compact top-bar trigger (mobile).
 */
export function UserMenu({ user: initialUser, variant }: { user: UserDTO; variant: "sidebar" | "avatar" }) {
  const t = useTranslations("app.nav");
  const me = useMe();
  const user = me.data?.user ?? initialUser;
  const workspace = me.data?.workspaces.find((w) => w.isPersonal) ?? me.data?.workspaces[0];
  const { signOut, pending } = useSignOut();
  const locale = useLocale();
  const setLocale = useSetLocale();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={t("accountMenu")}
        className={cn(
          "focus-ring flex items-center rounded-md text-left transition-colors",
          variant === "sidebar"
            ? "w-full gap-2.5 px-2 py-1.5 hover:bg-sidebar-accent"
            : "size-11 justify-center lg:size-9",
        )}
      >
        <UserAvatar user={user} />
        {variant === "sidebar" ? (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-small font-medium">{user.name}</span>
              <span className="block truncate text-caption text-muted-foreground">{workspace?.name ?? user.email}</span>
            </span>
            <ChevronsUpDown className="size-4 text-subtle-foreground" aria-hidden />
          </>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === "sidebar" ? "start" : "end"} side={variant === "sidebar" ? "top" : "bottom"} className="w-60">
        <DropdownMenuLabel className="font-normal">
          <span className="block truncate text-small font-medium text-foreground">{user.name}</span>
          <span className="block truncate text-caption text-muted-foreground">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/app/settings">
            <Settings aria-hidden />
            {t("settings")}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>
            <Languages aria-hidden />
            {t("language")}
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuRadioGroup
              value={locale}
              onValueChange={(v) => {
                if (v === locale || setLocale.isPending) return;
                setLocale.mutate(v as UiLocale, { onError: () => toast.error(t("languageFailed")) });
              }}
            >
              {UI_LOCALES.map((l) => (
                <DropdownMenuRadioItem key={l} value={l} lang={l}>
                  {l === "az" ? "Azərbaycanca" : "English"}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={pending}
          onSelect={(e) => {
            e.preventDefault();
            signOut();
          }}
        >
          <LogOut aria-hidden />
          {pending ? t("signingOut") : t("signOut")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
