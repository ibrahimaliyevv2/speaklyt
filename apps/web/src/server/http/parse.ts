import "server-only";
import { z } from "zod";
import { ApiError } from "./errors";

export function validationError(error: z.ZodError): ApiError {
  const flat = z.flattenError(error);
  return new ApiError("VALIDATION_ERROR", "Invalid request", {
    fieldErrors: flat.fieldErrors as Record<string, string[]>,
    formErrors: flat.formErrors,
  });
}

/** Parses + validates a JSON body. Malformed JSON → 400 VALIDATION_ERROR. */
export async function parseJson<S extends z.ZodType>(req: Request, schema: S): Promise<z.infer<S>> {
  let raw: unknown;
  try {
    const text = await req.text();
    raw = text.trim() === "" ? {} : JSON.parse(text);
  } catch {
    throw new ApiError("VALIDATION_ERROR", "Malformed JSON body", { fieldErrors: {}, formErrors: ["MALFORMED_JSON"] });
  }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}

/** Query string → object (repeated keys become arrays) → validated. */
export function parseQuery<S extends z.ZodType>(input: Request | URL | URLSearchParams, schema: S): z.infer<S> {
  const sp =
    input instanceof URLSearchParams ? input : input instanceof URL ? input.searchParams : new URL(input.url).searchParams;
  const obj: Record<string, string | string[]> = {};
  for (const key of new Set(sp.keys())) {
    const all = sp.getAll(key);
    obj[key] = all.length === 1 ? all[0]! : all;
  }
  const parsed = schema.safeParse(obj);
  if (!parsed.success) throw validationError(parsed.error);
  return parsed.data;
}
