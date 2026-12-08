import "server-only";
import { z } from "zod";

/** Trimmed string with length bounds. */
export const trimmed = (min: number, max: number) => z.string().trim().min(min).max(max);

/** Optional nullable string: trimmed; "" → null. */
export const nullableText = (max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? null : v),
    z.string().trim().max(max).nullable(),
  );

export const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Invalid date");

/** Accepts a single value or a repeated query param, always yields an array. */
export const repeatable = <T extends z.ZodType>(item: T) =>
  z.preprocess((v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]), z.array(item).optional());

export const limitParam = z.coerce.number().int().min(1).max(100).default(20);

export const emptyToUndefined = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** At least one key with a defined value. */
export const nonEmptyObject = <T extends Record<string, unknown>>(o: T) =>
  Object.values(o).some((v) => v !== undefined);
