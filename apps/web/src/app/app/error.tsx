"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("app.pageError");
  useEffect(() => {
    console.error(error);
  }, [error]);
  const digest = error instanceof Error && "digest" in error ? String((error as { digest?: string }).digest ?? "") : "";
  return (
    <div className="max-w-xl space-y-4 py-10">
      <h1 className="text-h1 font-semibold">{t("title")}</h1>
      <p className="text-body text-muted-foreground">{t("body")}</p>
      {digest ? <p className="timestamp">{t("reference", { id: digest })}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => retry()}>{t("retry")}</Button>
        <Button variant="outline" asChild>
          <Link href="/app/meetings">{t("back")}</Link>
        </Button>
      </div>
    </div>
  );
}
