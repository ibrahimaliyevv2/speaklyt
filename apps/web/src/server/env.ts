import "server-only";
import fs from "node:fs";
import path from "node:path";
import { config as loadDotenv } from "dotenv";
import { z } from "zod";
import { DEFAULT_MAX_UPLOAD_BYTES } from "@speaklyt/shared";

/** Walks up from cwd to the pnpm workspace root (falls back to cwd). */
function findRepoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return process.cwd();
}

export const REPO_ROOT = findRepoRoot();

// Next only reads apps/web/.env*; also load the repo-root .env without
// overriding anything already set (process env / apps/web/.env win).
const rootEnv = path.join(REPO_ROOT, ".env");
if (fs.existsSync(rootEnv)) loadDotenv({ path: rootEnv, override: false, quiet: true });

const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const schema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(32, "AUTH_SECRET must be at least 32 characters"),
  APP_URL: z.preprocess(emptyToUndefined, z.url().default("http://localhost:3000")),
  REDIS_URL: z.preprocess(emptyToUndefined, z.string().optional()),
  AUDIO_STORAGE_PATH: z.preprocess(emptyToUndefined, z.string().default("./storage/audio")),
  MAX_UPLOAD_SIZE: z.preprocess(
    emptyToUndefined,
    z.coerce.number().int().positive().default(DEFAULT_MAX_UPLOAD_BYTES),
  ),
  AI_WORKER_URL: z.preprocess(emptyToUndefined, z.url().default("http://localhost:8001")),
  LOG_LEVEL: z.preprocess(emptyToUndefined, z.enum(["debug", "info", "warn", "error"]).default("info")),
});

export type Env = z.infer<typeof schema> & { audioStorageRoot: string; appOrigin: string; secureCookies: boolean };

function loadEnv(): Env {
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment configuration:\n${issues}`);
  }
  const e = parsed.data;
  const appUrl = new URL(e.APP_URL);
  return {
    ...e,
    audioStorageRoot: path.isAbsolute(e.AUDIO_STORAGE_PATH)
      ? path.normalize(e.AUDIO_STORAGE_PATH)
      : path.resolve(REPO_ROOT, e.AUDIO_STORAGE_PATH),
    appOrigin: appUrl.origin,
    secureCookies: appUrl.protocol === "https:",
  };
}

const globalForEnv = globalThis as unknown as { __speaklytEnv?: Env };

/** Validated server environment (fails fast on first access). */
export const env: Env = globalForEnv.__speaklytEnv ?? (globalForEnv.__speaklytEnv = loadEnv());

/** For tests: re-read process.env. */
export function reloadEnvForTests(): Env {
  const next = loadEnv();
  Object.assign(env, next);
  return env;
}
