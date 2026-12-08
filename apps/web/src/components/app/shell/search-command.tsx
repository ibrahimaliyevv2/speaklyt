"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AudioLines, Plus, Search } from "lucide-react";
import { useTranslations } from "next-intl";
import {
  Command,
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useMeetings } from "@/lib/api/hooks";
import { useDebouncedValue } from "../lib/hooks";
import { StatusBadge } from "../status-badge";
import { NAV_ITEMS } from "./nav";

/** ⌘K palette: search meetings by title, jump to pages. */
export function SearchCommand({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const t = useTranslations("app.search");
  const tn = useTranslations("app.nav");
  const router = useRouter();
  const [query, setQuery] = useState("");
  const q = useDebouncedValue(query.trim(), 250);
  const meetings = useMeetings({ q: q || undefined, limit: 6 });
  const items = open ? (meetings.data?.pages[0]?.items ?? []) : [];

  const go = (href: string) => {
    onOpenChange(false);
    setQuery("");
    router.push(href);
  };

  return (
    <CommandDialog
      open={open}
      onOpenChange={(o) => {
        onOpenChange(o);
        if (!o) setQuery("");
      }}
      title={t("title")}
      description={t("description")}
    >
      {/* Results come from the server, so cmdk's own filtering is disabled. */}
      <Command shouldFilter={false}>
        <CommandInput value={query} onValueChange={setQuery} placeholder={t("placeholder")} />
        <CommandList className="max-h-[min(60dvh,420px)]">
          <CommandEmpty>{meetings.isFetching ? t("loading") : t("noResults")}</CommandEmpty>
          {query.trim() ? (
            <CommandGroup>
              <CommandItem value={`search-all-${query}`} onSelect={() => go(`/app/meetings?q=${encodeURIComponent(query.trim())}`)}>
                <Search aria-hidden />
                <span className="truncate">{t("searchAll", { q: query.trim() })}</span>
              </CommandItem>
            </CommandGroup>
          ) : null}
          {items.length > 0 ? (
            <CommandGroup heading={q ? t("matchingMeetings") : t("recentMeetings")}>
              {items.map((m) => (
                <CommandItem key={m.id} value={`meeting-${m.id}`} onSelect={() => go(`/app/meetings/${m.id}`)}>
                  <AudioLines aria-hidden />
                  <span className="min-w-0 flex-1 truncate">{m.title}</span>
                  <StatusBadge status={m.status} stage={m.processingStage} progress={m.processingProgress} />
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
          {!query.trim() ? (
            <CommandGroup heading={t("pages")}>
              <CommandItem value="new-meeting" onSelect={() => go("/app/meetings/new")}>
                <Plus aria-hidden />
                {tn("newMeeting")}
              </CommandItem>
              {NAV_ITEMS.map((item) => (
                <CommandItem key={item.key} value={`nav-${item.key}`} onSelect={() => go(item.href)}>
                  <item.icon aria-hidden />
                  {tn(item.key)}
                </CommandItem>
              ))}
            </CommandGroup>
          ) : null}
        </CommandList>
      </Command>
    </CommandDialog>
  );
}
