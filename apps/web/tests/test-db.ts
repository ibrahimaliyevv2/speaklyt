import path from "node:path";
import { config } from "dotenv";

export const WEB_ROOT = path.resolve(__dirname, "..");
export const REPO_ROOT = path.resolve(WEB_ROOT, "../..");
export const TEST_DB_NAME = "speaklyt_test";

/** DATABASE_URL of the dev DB with the database name swapped for the test DB. */
export function testDatabaseUrl(): { url: string; adminUrl: string } {
  config({ path: path.join(REPO_ROOT, ".env"), quiet: true });
  const base = process.env.TEST_DATABASE_URL ?? process.env.DATABASE_URL;
  if (!base) throw new Error("DATABASE_URL (or TEST_DATABASE_URL) must be set to run tests");
  const url = new URL(base);
  if (!process.env.TEST_DATABASE_URL) url.pathname = `/${TEST_DB_NAME}`;
  const admin = new URL(url.toString());
  admin.pathname = "/postgres";
  return { url: url.toString(), adminUrl: admin.toString() };
}
