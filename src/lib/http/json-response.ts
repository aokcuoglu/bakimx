import { z, type ZodType } from "zod"
import { UserFacingError } from "@/lib/user-error"

const INVALID_JSON_RESPONSE_MESSAGE = "Sunucudan geçersiz yanıt alındı. Lütfen tekrar deneyin; sorun sürerse destek ekibine bildirin."

export async function readJsonObject<T>(response: Response, schema: ZodType<T>): Promise<T> {
  const contentType = response.headers.get("content-type")?.toLowerCase() ?? ""
  if (!contentType.includes("application/json")) throw new UserFacingError(INVALID_JSON_RESPONSE_MESSAGE)

  let body: unknown
  try {
    body = await response.json()
  } catch {
    throw new UserFacingError(INVALID_JSON_RESPONSE_MESSAGE)
  }

  const parsed = schema.safeParse(body)
  if (!parsed.success) throw new UserFacingError(INVALID_JSON_RESPONSE_MESSAGE)
  return parsed.data
}

/** Lenient on purpose: gate responses add extra keys (`gate`, …) next to `error`/`code`. */
export const apiErrorBodySchema = z.object({ error: z.string().nullish(), code: z.string().nullish() })

/**
 * Reads a route response: on non-2xx throws a `UserFacingError` carrying the server's Turkish
 * `error` text (or `fallback`); on 2xx parses the body with `schema`. A non-JSON error body
 * (proxy HTML, 502 page) surfaces the controlled invalid-response message instead of a parse error.
 */
export async function readJsonOrThrow<T>(response: Response, schema: ZodType<T>, fallback: string): Promise<T> {
  if (!response.ok) {
    const body = await readJsonObject(response, apiErrorBodySchema)
    throw new UserFacingError(body.error?.trim() || fallback)
  }
  return readJsonObject(response, schema)
}
