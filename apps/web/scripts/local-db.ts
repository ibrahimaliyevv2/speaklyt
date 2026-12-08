/**
 * Runs a local PostgreSQL server without Docker, using the `embedded-postgres`
 * binaries from node_modules. Data lives in <repo>/.data/postgres.
 *
 *   pnpm db:local            # start (Ctrl+C to stop)
 *
 * Connection settings come from DATABASE_URL (host must be localhost).
 */
import fs from "node:fs";
import path from "node:path";
import { config } from "dotenv";
import EmbeddedPostgres from "embedded-postgres";

const repoRoot = path.resolve(__dirname, "../../..");
config({ path: path.join(repoRoot, ".env") });

const url = new URL(process.env.DATABASE_URL ?? "postgresql://speaklyt:speaklyt@localhost:5433/speaklyt");
if (!["localhost", "127.0.0.1"].includes(url.hostname)) {
  console.error(`DATABASE_URL points to ${url.hostname}; db:local only runs a server on localhost.`);
  process.exit(1);
}

const databaseDir = path.join(repoRoot, ".data", "postgres");
const database = url.pathname.replace(/^\//, "") || "speaklyt";
const firstRun = !fs.existsSync(path.join(databaseDir, "PG_VERSION"));

const pg = new EmbeddedPostgres({
  databaseDir,
  user: decodeURIComponent(url.username || "speaklyt"),
  password: decodeURIComponent(url.password || "speaklyt"),
  port: Number(url.port || 5433),
  persistent: true,
  // On Windows initdb otherwise picks the ANSI code page (WIN1252), which
  // cannot store Azerbaijani letters such as "ə".
  initdbFlags: ["--encoding=UTF8", "--locale=C"],
});

async function main() {
  if (firstRun) {
    console.log(`Initialising a new cluster in ${databaseDir} …`);
    await pg.initialise();
  }
  await pg.start();
  if (firstRun) {
    // template0 + explicit encoding so the database is UTF8 regardless of cluster defaults.
    const client = pg.getPgClient();
    await client.connect();
    await client.query(`CREATE DATABASE "${database}" TEMPLATE template0 ENCODING 'UTF8' LC_COLLATE 'C' LC_CTYPE 'C'`);
    await client.end();
    console.log(`Created database "${database}". Next: pnpm db:deploy && pnpm db:seed`);
  }
  console.log(`PostgreSQL is running on localhost:${url.port || 5433} (database "${database}"). Ctrl+C to stop.`);
}

async function shutdown() {
  console.log("\nStopping PostgreSQL …");
  await pg.stop();
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

main().catch(async (err) => {
  console.error(err);
  await pg.stop().catch(() => {});
  process.exit(1);
});
