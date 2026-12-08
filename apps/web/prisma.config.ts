import "dotenv/config";
import path from "node:path";
import { config } from "dotenv";
import { defineConfig, env } from "prisma/config";

// Load the repo-root .env too (apps/web/.env takes precedence if present).
config({ path: path.resolve(__dirname, "../../.env") });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
  datasource: {
    url: env("DATABASE_URL"),
  },
});
