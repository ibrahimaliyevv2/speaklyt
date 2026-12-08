import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@/components/ui/button";

export default async function AppNotFound() {
  const t = await getTranslations("app.notFound");
  return (
    <div className="max-w-xl space-y-4 py-10">
      <h1 className="text-h1 font-semibold">{t("title")}</h1>
      <p className="text-body text-muted-foreground">{t("body")}</p>
      <Button variant="outline" asChild>
        <Link href="/app/meetings">{t("back")}</Link>
      </Button>
    </div>
  );
}
