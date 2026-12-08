import "server-only";
import { createHmac } from "node:crypto";
import type Redis from "ioredis";
import { env } from "./env";
import { ApiError } from "./http/errors";

/** Limits from docs/ARCHITECTURE.md §6 (fixed window). */
export const RATE_LIMITS = {
  loginIpEmail: { max: 10, windowSeconds: 15 * 60 },
  loginIp: { max: 50, windowSeconds: 15 * 60 },
  register: { max: 5, windowSeconds: 60 * 60 },
  upload: { max: 20, windowSeconds: 60 * 60 },
  sensitive: { max: 5, windowSeconds: 15 * 60 },
  general: { max: 300, windowSeconds: 60 },
} as const;

export type RateLimitName = keyof typeof RATE_LIMITS;

export interface RateLimitResult {
  ok: boolean;
  count: number;
  retryAfterSeconds: number;
}

interface Store {
  hit(key: string, windowSeconds: number): Promise<{ count: number; ttlSeconds: number }>;
  reset(): Promise<void>;
}

class MemoryStore implements Store {
  private map = new Map<string, { count: number; resetAt: number }>();
  private lastSweep = Date.now();

  async hit(key: string, windowSeconds: number) {
    const now = Date.now();
    if (now - this.lastSweep > 60_000) {
      for (const [k, v] of this.map) if (v.resetAt <= now) this.map.delete(k);
      this.lastSweep = now;
    }
    let entry = this.map.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowSeconds * 1000 };
      this.map.set(key, entry);
    }
    entry.count += 1;
    return { count: entry.count, ttlSeconds: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
  }

  async reset() {
    this.map.clear();
  }
}

class RedisStore implements Store {
  constructor(private redis: Redis) {}

  async hit(key: string, windowSeconds: number) {
    const k = `speaklyt:rl:${key}`;
    const res = await this.redis.multi().incr(k).expire(k, windowSeconds, "NX").ttl(k).exec();
    const count = Number(res?.[0]?.[1] ?? 1);
    const ttl = Number(res?.[2]?.[1] ?? windowSeconds);
    return { count, ttlSeconds: ttl > 0 ? ttl : windowSeconds };
  }

  async reset() {
    // Not used for Redis (tests use memory).
  }
}

const globalForRl = globalThis as unknown as { __speaklytRlStore?: Store; __speaklytRlFallback?: Store };

async function getStore(): Promise<Store> {
  if (globalForRl.__speaklytRlStore) return globalForRl.__speaklytRlStore;
  if (env.REDIS_URL) {
    const { default: IORedis } = await import("ioredis");
    const redis = new IORedis(env.REDIS_URL, { maxRetriesPerRequest: 1, enableOfflineQueue: false, lazyConnect: false });
    redis.on("error", (err) => console.warn("[rate-limit] redis error:", err.message));
    globalForRl.__speaklytRlStore = new RedisStore(redis);
  } else {
    globalForRl.__speaklytRlStore = new MemoryStore();
  }
  return globalForRl.__speaklytRlStore;
}

function fallbackStore(): Store {
  return (globalForRl.__speaklytRlFallback ??= new MemoryStore());
}

/** Keys are HMAC'd so raw emails/IPs never land in Redis. */
function hashKey(name: string, key: string): string {
  return `${name}:${createHmac("sha256", env.AUTH_SECRET).update(key).digest("base64url").slice(0, 32)}`;
}

export async function hitRateLimit(name: RateLimitName, key: string): Promise<RateLimitResult> {
  const { max, windowSeconds } = RATE_LIMITS[name];
  const hashed = hashKey(name, key);
  let result: { count: number; ttlSeconds: number };
  try {
    result = await (await getStore()).hit(hashed, windowSeconds);
  } catch {
    // Redis down: degrade to the in-memory limiter rather than failing requests.
    result = await fallbackStore().hit(hashed, windowSeconds);
  }
  return { ok: result.count <= max, count: result.count, retryAfterSeconds: result.ttlSeconds };
}

/** Throws 429 RATE_LIMITED (+ Retry-After) when exceeded. */
export async function enforceRateLimit(name: RateLimitName, key: string): Promise<void> {
  const r = await hitRateLimit(name, key);
  if (!r.ok) {
    throw new ApiError(
      "RATE_LIMITED",
      "Too many requests",
      { retryAfterSeconds: r.retryAfterSeconds },
      { "Retry-After": String(r.retryAfterSeconds) },
    );
  }
}

/** Tests only. */
export async function resetRateLimits(): Promise<void> {
  await (await getStore()).reset();
  await fallbackStore().reset();
}

export function clientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    const first = xff.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "unknown";
}
