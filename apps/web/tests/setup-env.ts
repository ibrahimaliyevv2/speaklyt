import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { testDatabaseUrl } from "./test-db";

// Runs before every test file, before any app module is imported.
const { url } = testDatabaseUrl();
const storage = fs.mkdtempSync(path.join(os.tmpdir(), "speaklyt-test-audio-"));

Object.assign(process.env, {
  NODE_ENV: "test",
  DATABASE_URL: url,
  APP_URL: "http://localhost:3000",
  REDIS_URL: "",
  AUDIO_STORAGE_PATH: storage,
  MAX_UPLOAD_SIZE: String(1024 * 1024), // 1 MiB keeps the oversize test fast
  AI_WORKER_URL: "http://127.0.0.1:9", // nothing listens here → offline
  LOG_LEVEL: "error",
});
process.env.AUTH_SECRET ||= "test-secret-test-secret-test-secret-123456";
