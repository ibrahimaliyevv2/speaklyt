import type { ReactNode } from "react";
import type { Metadata } from "next";
import { QueryProvider } from "@/components/providers/query-provider";
import { AppShell } from "@/components/app/shell/app-shell";
import { requireUserOrRedirect } from "@/server/auth";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function AppLayout({ children }: { children: ReactNode }) {
  const { user } = await requireUserOrRedirect("/app");
  return (
    <QueryProvider>
      <AppShell user={user}>{children}</AppShell>
    </QueryProvider>
  );
}
