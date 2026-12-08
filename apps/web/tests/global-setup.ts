import { execSync } from "node:child_process";
import { Client } from "pg";
import { testDatabaseUrl, WEB_ROOT } from "./test-db";

/** Creates (UTF8) and migrates the isolated test database once per run. */
export default async function setup() {
  const { url, adminUrl } = testDatabaseUrl();
  const dbName = decodeURIComponent(new URL(url).pathname.slice(1));
  if (!/^[A-Za-z0-9_]+$/.test(dbName)) throw new Error(`Unsafe test database name: ${dbName}`);

  const admin = new Client({ connectionString: adminUrl });
  await admin.connect();
  try {
    const existing = await admin.query<{ enc: string }>(
      "SELECT pg_encoding_to_char(encoding) AS enc FROM pg_database WHERE datname = $1",
      [dbName],
    );
    if (existing.rows[0] && existing.rows[0].enc !== "UTF8") {
      await admin.query(`DROP DATABASE "${dbName}" WITH (FORCE)`);
      existing.rows.length = 0;
    }
    if (!existing.rows[0]) {
      await admin.query(
        `CREATE DATABASE "${dbName}" TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`,
      );
    }
  } finally {
    await admin.end();
  }

  execSync("pnpm exec prisma migrate deploy", {
    cwd: WEB_ROOT,
    env: { ...process.env, DATABASE_URL: url },
    stdio: "pipe",
  });
}
