import "server-only";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@/generated/prisma/client";
import { env } from "./env";

function createClient() {
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: env.DATABASE_URL }),
    log: env.LOG_LEVEL === "debug" ? ["query", "warn", "error"] : ["warn", "error"],
  });
}

export type DbClient = ReturnType<typeof createClient>;
export type TxClient = Parameters<Parameters<DbClient["$transaction"]>[0]>[0];

const globalForDb = globalThis as unknown as { __speaklytPrisma?: DbClient };

export const prisma: DbClient = globalForDb.__speaklytPrisma ?? createClient();

if (env.NODE_ENV !== "production") globalForDb.__speaklytPrisma = prisma;
