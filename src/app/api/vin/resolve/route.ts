import { NextResponse } from "next/server"
import { z } from "zod/v4"
import { apiErrorResponse, gateErrorResponse } from "@/lib/api-errors"
import { requireWritableWorkshop } from "@/lib/auth"
import { featureLockedMessage, getPlanState, hasWorkshopFeature } from "@/lib/plan"
import { resolveWorkshopQuotaContext } from "@/lib/rapidapi-quota"
import { rateLimit } from "@/lib/rate-limit"
import { resolveVinToCatalog } from "@/lib/vin/resolve"
import { VinLookupError, isValidVin } from "@/lib/vin/types"

const bodySchema = z.object({
  vin: z.string().min(1),
  hints: z
    .object({
      engineDisplacement: z.string().optional(),
      enginePower: z.string().optional(),
      fuelType: z.string().optional(),
      firstRegistrationDate: z.string().optional(),
      modelYear: z.number().int().optional(),
    })
    .optional(),
})

export async function POST(request: Request) {
  let gate: Awaited<ReturnType<typeof requireWritableWorkshop>>
  try {
    gate = await requireWritableWorkshop("records.create")
  } catch (err) {
    return apiErrorResponse(err)
  }
  const { user, workshop } = gate

  if (!hasWorkshopFeature(workshop, "vinLookup")) {
    return NextResponse.json(
      {
        error: featureLockedMessage("vinLookup"),
        code: "feature_locked",
        currentTier: getPlanState(workshop).tier,
      },
      { status: 403 }
    )
  }

  // Cache hits are cheap, but every miss is a billed provider call — keep the
  // per-workshop window tight.
  const limit = await rateLimit(`vin:${user.workshopId}`, 10, 60_000)
  if (!limit.allowed) {
    return NextResponse.json(
      { error: "Çok fazla şase sorgusu yapıldı. Lütfen biraz bekleyip tekrar deneyin." },
      { status: 429, headers: { "Retry-After": String(Math.ceil(limit.retryAfterMs / 1000)) } }
    )
  }

  let body: z.infer<typeof bodySchema>
  try {
    body = bodySchema.parse(await request.json())
  } catch {
    return NextResponse.json({ error: "Geçersiz istek gövdesi" }, { status: 400 })
  }

  if (!isValidVin(body.vin)) {
    return NextResponse.json(
      { error: "Geçersiz şase numarası (17 karakter olmalı, I/O/Q harfleri içeremez)." },
      { status: 400 }
    )
  }

  try {
    const resolution = await resolveVinToCatalog(
      body.vin,
      body.hints ?? {},
      await resolveWorkshopQuotaContext(workshop),
    )
    return NextResponse.json(resolution)
  } catch (err) {
    if (err instanceof VinLookupError) {
      const status =
        err.code === "invalid_vin" ? 400 : err.code === "quota_exceeded" ? 429 : err.code === "config_error" ? 500 : 502
      return NextResponse.json({ error: err.message, code: err.code }, { status })
    }
    const gateResponse = gateErrorResponse(err)
    if (gateResponse) return gateResponse
    console.error("[vin/resolve]", err instanceof Error ? err.message : err)
    return NextResponse.json(
      { error: "Şase sorgulama sırasında beklenmeyen bir hata oluştu. Lütfen tekrar deneyin." },
      { status: 500 }
    )
  }
}
