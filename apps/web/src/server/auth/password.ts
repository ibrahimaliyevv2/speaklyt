import "server-only";
import { hash, verify } from "@node-rs/argon2";

// argon2id (Algorithm.Argon2id = 2; const enum can't be imported with isolatedModules).
const OPTIONS = { algorithm: 2, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(password: string): Promise<string> {
  return hash(password, OPTIONS as never);
}

export async function verifyPassword(passwordHash: string, password: string): Promise<boolean> {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false;
  }
}

let dummyHash: Promise<string> | null = null;

/** Burns the same time as a real verify; used when the email is unknown. */
export async function dummyVerify(password: string): Promise<false> {
  dummyHash ??= hashPassword("speaklyt-dummy-password-for-timing");
  await verifyPassword(await dummyHash, password);
  return false;
}
