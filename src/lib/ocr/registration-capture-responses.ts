import { z } from "zod"
import { readJsonOrThrow } from "@/lib/http/json-response"

const ocrFieldSchema = z.object({
  value: z.string(),
  confidence: z.number().nullish().transform((confidence) => confidence ?? undefined),
})

/**
 * `result` is loose: the cache-hit path returns the stored fields plus technical ones
 * (`commercialName`, `fuelType`, …) that the form parsers read by key.
 */
export const registrationOcrResponseSchema = z.object({
  result: z.looseObject({
    plate: ocrFieldSchema,
    vin: ocrFieldSchema,
    ownerName: ocrFieldSchema,
    ownerSurname: ocrFieldSchema,
    brand: ocrFieldSchema,
    model: ocrFieldSchema,
    vehicleType: ocrFieldSchema,
    modelYear: ocrFieldSchema,
    engineNo: ocrFieldSchema,
    registrationDate: ocrFieldSchema,
    identityOrTaxNumber: ocrFieldSchema.optional(),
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
  fallback = "Ruhsat okuma başarısız oldu",
): Promise<RegistrationOcrResponse> {
  return readJsonOrThrow(response, registrationOcrResponseSchema, fallback)
}

export function readRegistrationConfirmResponse(response: Response): Promise<RegistrationConfirmResponse> {
  return readJsonOrThrow(response, registrationConfirmResponseSchema, "Kayıt sırasında hata oluştu")
}
