import { NextResponse } from "next/server"
import { getCurrentUserWithWorkshop } from "@/lib/auth"
import { assertWritableOr403 } from "@/lib/plan-guard"
import { featureLockedMessage, hasWorkshopFeature } from "@/lib/plan"
import { getOcrProvider } from "@/lib/ocr/provider"
import { ocrProviderErrorResponse } from "@/lib/ocr/provider-error"
import { hashImageBuffer } from "@/lib/ocr/image-hash"
import { normalizeRegistrationImage } from "@/lib/ocr/normalize-registration-image"
import { parseOcrImageRequest } from "@/lib/ocr/parse-image-request"
import { prisma } from "@/lib/db"
import { AuditLogAction } from "@/lib/audit"
import { grantVehicleHistoryAccess } from "@/lib/vehicle-history/access"
import { resolveBillingAccount } from "@/lib/billing/account"
import {
  OCR_FAIR_USE_EXCEEDED_CODE,
  countOcrFairUseScans,
  decideOcrFairUse,
  ocrFairUseExceededMessage,
  ocrFairUseScope,
  ocrFairUseWindow,
  resolveOcrFairUseLimit,
} from "@/lib/ocr/fair-use"

export async function POST(request: Request) {
  try {
    const { user, workshop } = await getCurrentUserWithWorkshop()
    const locked = assertWritableOr403(workshop)
    if (locked) return locked

    if (!hasWorkshopFeature(workshop, "ocrIntake")) {
      return NextResponse.json(
        { error: featureLockedMessage("ocrIntake"), code: "feature_locked" },
        { status: 403 },
      )
    }

    const parsed = await parseOcrImageRequest(request)
    if (parsed instanceof NextResponse) return parsed
    const { imageBuffer, mimeType } = parsed

    const imageHash = hashImageBuffer(imageBuffer)
    const provider = await getOcrProvider()

    // Byte-hash dedup: aynı görsel daha önce (aynı provider ile) okunduysa
    // provider'ı hiç çağırmadan cache'ten dön. Mock asla cache'lenmez.
    const cachedLog =
      provider.name === "mock"
        ? null
        : await prisma.ocrLog.findFirst({
            where: {
              workshopId: user.workshopId,
              imageHash,
              ocrProvider: provider.name,
              extractedJson: { not: null },
            },
            orderBy: { createdAt: "desc" },
          })

    // Adil kullanım (#1051): ücretli sağlayıcı çağrısından ÖNCE, hesap geneli
    // aylık sayım. Cache hit sağlayıcıyı çağırmadığı için sınırdan etkilenmez.
    // Önbellek anahtarı ham baytlardan çıktığı için karar normalize etmeden
    // verilir: reddedilen istek görsel işleme maliyeti doğurmaz. Şube kimlikleri
    // yalnız oturum atölyesinden çözülür, istekten okunmaz.
    let fairUseNotice: string | null = null
    if (!cachedLog) {
      const account = await resolveBillingAccount(workshop)
      const fairUseScope = ocrFairUseScope(workshop.id, account.workshopIds)
      // Etkin sınır = ticari sabit + hesabın bu ayki ek hakkı (#1113, hesap satırından).
      const limit = await resolveOcrFairUseLimit(workshop, account)
      // Say-sonra-çağır bilinçli olarak atomik değil: sınıra yakın eşzamanlı
      // okumalar sınırı birkaç adet aşabilir ya da bir eşik uyarısını atlayabilir —
      // adil kullanım sınırı için kabul edilebilir (kota kilidi gerekmez).
      const usedBefore = await countOcrFairUseScans(fairUseScope)
      const fairUse = decideOcrFairUse(usedBefore, limit, fairUseScope.length)
      if (!fairUse.allowed) {
        return NextResponse.json(
          {
            error: ocrFairUseExceededMessage(limit, ocrFairUseWindow().renewsAt),
            code: OCR_FAIR_USE_EXCEEDED_CODE,
          },
          { status: 429 },
        )
      }
      fairUseNotice = fairUse.notice
    }

    // Vision OCR için rengi koru (gri tonlama yalnız Tesseract/plaka içindir).
    // Preview UI için cache hit'te de normalize yaparız (ucuz kısım); yalnız OCR atlanır.
    const normalizedImage = await normalizeRegistrationImage(imageBuffer, mimeType, { grayscale: false })

    if (cachedLog) {
      // Extraction'ı önceki satırdan aynen al; bu tarama için YENİ bir OcrLog aç
      // (her taramanın kendi confirmedJson slotu olmalı, confirm akışı bozulmasın).
      const cachedFields = JSON.parse(cachedLog.extractedJson as string) as Record<
        string,
        { value: string; confidence?: number }
      >

      const cachedOcrLog = await prisma.ocrLog.create({
        data: {
          workshopId: user.workshopId,
          ocrProvider: provider.name,
          rawText: cachedLog.rawText,
          extractedJson: cachedLog.extractedJson,
          imageHash,
          scanType: "registration",
          // Sağlayıcı çağrılmadı: adil kullanım sayımına girmez (#1051).
          cacheHit: true,
          userId: user.id,
        },
      })

      await AuditLogAction(
        user.workshopId,
        user.id,
        "OcrLog",
        cachedOcrLog.id,
        "ocr_capture",
        JSON.stringify({ provider: provider.name, cacheHit: true, sourceOcrLogId: cachedLog.id })
      )

      // Ruhsat bu atölyede okutuldu ⇒ servisler arası geçmiş maskesi kalkar
      // (BAK-77). Cache hit'te de sayılır: kullanıcı yine ruhsatı elinde tutuyor.
      await grantVehicleHistoryAccess({
        workshopId: user.workshopId,
        plate: cachedFields.plate?.value ?? "",
        vin: cachedFields.vin?.value ?? null,
        userId: user.id,
        ocrLogId: cachedOcrLog.id,
      })

      return NextResponse.json({
        result: { ...cachedFields, provider: provider.name },
        ocrLogId: cachedOcrLog.id,
        provider: provider.name,
        previewDataUrl: normalizedImage.previewDataUrl,
      })
    }

    const result = await provider.extractRegistration(
      normalizedImage.buffer,
      normalizedImage.mimeType
    )

    const extractedJson = JSON.stringify({
      plate: result.plate,
      vin: result.vin,
      ownerName: result.ownerName,
      ownerSurname: result.ownerSurname,
      identityOrTaxNumber: result.identityOrTaxNumber,
      brand: result.brand,
      model: result.model,
      vehicleType: result.vehicleType,
      modelYear: result.modelYear,
      engineNo: result.engineNo,
      registrationDate: result.registrationDate,
      commercialName: result.commercialName,
      fuelType: result.fuelType,
      engineDisplacement: result.engineDisplacement,
      enginePower: result.enginePower,
      inspectionValidUntil: result.inspectionValidUntil,
    })

    const ocrLog = await prisma.ocrLog.create({
      data: {
        workshopId: user.workshopId,
        ocrProvider: provider.name,
        rawText: result.rawText,
        extractedJson,
        imageHash: provider.name === "mock" ? null : imageHash,
        scanType: "registration",
        userId: user.id,
      },
    })

    await AuditLogAction(
      user.workshopId,
      user.id,
      "OcrLog",
      ocrLog.id,
      "ocr_capture",
      JSON.stringify({ provider: provider.name })
    )

    // Bkz. cache hit dalındaki aynı çağrı (BAK-77).
    await grantVehicleHistoryAccess({
      workshopId: user.workshopId,
      plate: result.plate.value,
      vin: result.vin.value,
      userId: user.id,
      ocrLogId: ocrLog.id,
    })

    const { rawText: _, ...publicResult } = result

    return NextResponse.json({
      result: publicResult,
      ocrLogId: ocrLog.id,
      provider: provider.name,
      previewDataUrl: normalizedImage.previewDataUrl,
      ...(fairUseNotice ? { notice: fairUseNotice } : {}),
    })
  } catch (err) {
    const unavailable = ocrProviderErrorResponse(err, "smart-capture")
    if (unavailable) return unavailable
    const message = err instanceof Error ? err.message : "Bir hata oluştu"
    console.error("[OCR ERROR]", err)
    return NextResponse.json({ error: message }, { status: 500 })
  }
}
