import { z } from "zod"
import { readJsonOrThrow } from "@/lib/http/json-response"

export const REGISTRATION_READ_FAILED_MESSAGE = "Ruhsat okunamadı. Fotoğrafı daha net çekip tekrar deneyin."
export const REGISTRATION_READ_NETWORK_MESSAGE = "Ruhsat okunamadı. Bağlantınızı kontrol edip tekrar deneyin."
export const REGISTRATION_IMAGE_READ_MESSAGE = "Görsel okunamadı. Başka bir fotoğraf seçip tekrar deneyin."

// Every field is optional: a successful (already billed) read must not become an
// "invalid response" because one field is missing, and old cache-hit rows may lack some.
const ocrFieldSchema = z.object({
  value: z.string().nullish(),
  confidence: z.number().nullish().transform((confidence) => confidence ?? undefined),
})

/**
 * `result` is loose: the cache-hit path returns the stored fields plus technical ones
 * (`commercialName`, `fuelType`, …) that the form parsers read by key.
 */
export const registrationOcrResponseSchema = z.object({
  result: z.looseObject({
    plate: ocrFieldSchema.nullish(),
    vin: ocrFieldSchema.nullish(),
    ownerName: ocrFieldSchema.nullish(),
    ownerSurname: ocrFieldSchema.nullish(),
    brand: ocrFieldSchema.nullish(),
    model: ocrFieldSchema.nullish(),
    vehicleType: ocrFieldSchema.nullish(),
    modelYear: ocrFieldSchema.nullish(),
    engineNo: ocrFieldSchema.nullish(),
    registrationDate: ocrFieldSchema.nullish(),
    identityOrTaxNumber: ocrFieldSchema.nullish(),
  }),
  ocrLogId: z.string().min(1),
  provider: z.string().optional(),
  previewDataUrl: z.string().optional(),
  notice: z.string().optional(),
})

export const registrationConfirmResponseSchema = z.object({
  customerId: z.string(),
  vehicleId: z.string(),
  customerCreated: z.boolean(),
  vehicleCreated: z.boolean(),
  vehicleCustomerChanged: z.boolean(),
  customerName: z.string(),
  vehicleLabel: z.string(),
  catalogLinked: z.boolean().optional(),
  intakeUrl: z.string(),
  warnings: z.array(z.string()).optional(),
})

export type RegistrationOcrResponse = z.infer<typeof registrationOcrResponseSchema>
export type RegistrationConfirmResponse = z.infer<typeof registrationConfirmResponseSchema>

export function readRegistrationOcrResponse(
  response: Response,
  fallback = REGISTRATION_READ_FAILED_MESSAGE,
): Promise<RegistrationOcrResponse> {
  return readJsonOrThrow(response, registrationOcrResponseSchema, fallback)
}

export function readRegistrationConfirmResponse(response: Response): Promise<RegistrationConfirmResponse> {
  return readJsonOrThrow(response, registrationConfirmResponseSchema, "Kayıt sırasında hata oluştu")
}
