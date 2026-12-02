"use client"

import { useState, useRef } from "react"
import { notifyOcrFairUse } from "@/lib/ocr/notify-fair-use"
import Image from "next/image"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import Link from "next/link"
import { Camera, Upload, Loader2, CheckCircle2, AlertTriangle, ScanLine, ArrowRight, User, Car, ClipboardList, Info } from "lucide-react"
import { RegistrationScanner } from "@/components/intake/registration-scanner"
import type { OcrFieldConfidence, OcrProviderName } from "@/lib/ocr/types"
import { LOW_CONFIDENCE_THRESHOLD } from "@/lib/ocr/types"
import { prepareRegistrationImage } from "@/lib/ocr/prepare-registration-image"
import { formatPhoneTR } from "@/lib/format"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"
import { userErrorMessage } from "@/lib/user-error"

type Step = "upload" | "processing" | "confirm" | "saving"

const LOADING_STEPS: Step[] = ["saving"]

const PROVIDER_LABELS: Record<OcrProviderName, string> = {
  mock: "Demo (Mock)",
  openai: "OpenAI Vision",
  anthropic: "Claude Vision",
}

type SaveResult = {
  customerId: string
  vehicleId: string
  customerCreated: boolean
  vehicleCreated: boolean
  vehicleCustomerChanged: boolean
  customerName: string
  vehicleLabel: string
  catalogLinked?: boolean
  intakeUrl: string
  warnings?: string[]
}

type FieldConfig = {
  key: string
  label: string
  required?: boolean
  placeholder?: string
  uppercase?: boolean
  helperText?: string
}

const FIELD_CONFIGS: FieldConfig[] = [
  { key: "plate", label: "Plaka", required: true, uppercase: true },
  { key: "vin", label: "Şase no" },
  { key: "ownerName", label: "Araç Sahibi Adı" },
  { key: "ownerSurname", label: "Araç Sahibi Soyadı" },
  {
    key: "identityOrTaxNumber",
    label: "T.C. Kimlik / Vergi No",
    helperText:
      "11 hane T.C. kimlik, 10 hane vergi numarası olarak müşteri ek bilgilerine kaydedilir.",
  },
  { key: "phone", label: "Müşteri Telefonu", required: true, placeholder: "0555 123 4567", helperText: "Mevcut müşteri bu numarayla bulunur; yoksa Müşteriler bölümünde yeni kayıt oluşturulur." },
  { key: "brand", label: "Marka", required: true },
  { key: "model", label: "Model", required: true },
  { key: "vehicleType", label: "Araç Tipi" },
  { key: "modelYear", label: "Model Yılı" },
  { key: "engineNo", label: "Motor No" },
  { key: "registrationDate", label: "Tescil Tarihi" },
]

function ConfidenceIndicator({ confidence }: { confidence?: number }) {
  if (confidence === undefined || confidence === null) return null
  const isLow = confidence < LOW_CONFIDENCE_THRESHOLD
  const pct = Math.round(confidence * 100)
  return (
    <span
      className={`ml-2 inline-flex items-center gap-0.5 text-xs font-medium text-foreground`}
      title={`Güven: %${pct}`}
    >
      {isLow && <AlertTriangle className="size-3 text-warning-strong" />}
      %{pct}
    </span>
  )
}

export function SmartCaptureRegistration() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [step, setStep] = useState<Step>("upload")
  const [error, setError] = useState("")
  const [imagePreview, setImagePreview] = useState<string | null>(null)
  const [ocrResult, setOcrResult] = useState<Record<string, OcrFieldConfidence> | null>(null)
  const [ocrLogId, setOcrLogId] = useState<string | null>(null)
  const [ocrProvider, setOcrProvider] = useState<OcrProviderName | null>(null)
  const [confirmedFields, setConfirmedFields] = useState<Record<string, string>>({})
  const [saveResult, setSaveResult] = useState<SaveResult | null>(null)
  const [scannerOpen, setScannerOpen] = useState(false)

  async function handleFileSelected(file: File) {
    setError("")
    setStep("processing")

    let preparedFile: File
    try {
      preparedFile = await prepareRegistrationImage(file)
    } catch (err) {
      setError(userErrorMessage(err, "Görsel hazırlanamadı. Lütfen tekrar deneyin ya da başka bir fotoğraf seçin."))
      setStep("upload")
      return
    }

    const reader = new FileReader()
    reader.onload = async () => {
      const dataUrl = reader.result as string
      if (preparedFile.type !== "image/heic" && preparedFile.type !== "image/heif") {
        setImagePreview(dataUrl)
      }

      try {
        const res = await branchFetch("/api/smart-capture/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageDataUrl: dataUrl,
            mimeType: preparedFile.type,
          }),
        })

        const data = await res.json()

        if (!res.ok) {
          setError(data.error || "Ruhsat okuma başarısız oldu")
          setStep("upload")
          return
        }

        // Adil kullanım eşiği (%80/%90/son hak) — sunucu yalnız eşikte gönderir (#1051).
        notifyOcrFairUse(data.notice)
        setOcrResult(data.result)
        setOcrLogId(data.ocrLogId)
        setOcrProvider(data.provider || null)
        if (data.previewDataUrl) {
          setImagePreview(data.previewDataUrl)
        }
        setConfirmedFields({
          plate: data.result.plate.value,
          vin: data.result.vin.value,
          ownerName: data.result.ownerName.value,
          ownerSurname: data.result.ownerSurname.value,
          identityOrTaxNumber: data.result.identityOrTaxNumber?.value || "",
          phone: "",
          brand: data.result.brand.value,
          model: data.result.model.value,
          vehicleType: data.result.vehicleType.value,
          modelYear: data.result.modelYear.value,
          engineNo: data.result.engineNo.value,
          registrationDate: data.result.registrationDate.value,
        })
        setStep("confirm")
      } catch (err) {
        setError(branchFetchErrorMessage(err, "Bağlantı hatası. Lütfen tekrar deneyin."))
        setStep("upload")
      }
    }
    reader.onerror = () => {
      setError("Görsel dosyası okunamadı")
      setStep("upload")
    }
    reader.readAsDataURL(preparedFile)
  }

  function handleInputChange(field: string, value: string) {
    setConfirmedFields((prev) => ({ ...prev, [field]: value }))
  }

  async function handleConfirm() {
    setStep("saving")
    setError("")

    try {
      const res = await branchFetch("/api/smart-capture/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ocrLogId,
          confirmedFields,
        }),
      })

      const data = await res.json()

      if (!res.ok) {
        setError(data.error || "Kayıt sırasında hata oluştu")
        setStep("confirm")
        return
      }

      setSaveResult(data)
      setStep("confirm")
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Kayıt sırasında bağlantı hatası"))
      setStep("confirm")
    }
  }

  function getFieldConfidence(key: string): number | undefined {
    if (!ocrResult || !ocrResult[key]) return undefined
    return ocrResult[key].confidence
  }

  function isLowConfidence(key: string): boolean {
    const conf = getFieldConfidence(key)
    return conf !== undefined && conf !== null && conf < LOW_CONFIDENCE_THRESHOLD
  }

  if (saveResult) {
    return (
      <div className="space-y-5">
        <Card className="border-success/20 bg-success/10">
          <CardContent className="py-8">
            <div className="mx-auto max-w-2xl text-center">
              <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-success/10">
                <CheckCircle2 className="size-7 text-success-strong" />
              </div>
              <h3 className="mt-4 text-xl font-bold text-foreground">Müşteri ve araç hazır</h3>
              <p className="mt-1 text-sm text-muted-foreground">
                Ruhsat bilgileri kaydedildi. Şimdi araç kabul sürecine geçebilirsiniz.
              </p>
            </div>
          </CardContent>
        </Card>

        {saveResult.warnings && saveResult.warnings.length > 0 && (
          <Alert variant="warning" className="space-y-1">
            {saveResult.warnings.map((w, i) => (
              <p key={i} className="flex items-start gap-2 text-sm">
                <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                {w}
              </p>
            ))}
          </Alert>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardContent className="flex items-start gap-3 py-5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-strong">
                <User className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Müşteri</p>
                <p className="mt-1 font-semibold text-foreground">{saveResult.customerName}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {saveResult.customerCreated ? "Müşteriler bölümüne yeni kayıt eklendi." : "Mevcut müşteri kaydı kullanıldı."}
                </p>
                <Link href={`/customers/${saveResult.customerId}`} className="mt-3 inline-flex text-sm font-medium text-primary hover:underline">
                  Müşteriyi görüntüle
                </Link>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex items-start gap-3 py-5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-strong">
                <Car className="size-5" />
              </div>
              <div className="min-w-0">
                <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">Araç</p>
                <p className="mt-1 font-semibold text-foreground">{saveResult.vehicleLabel}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {saveResult.vehicleCreated
                    ? "Araçlar bölümüne yeni kayıt eklendi."
                    : saveResult.vehicleCustomerChanged
                      ? "Mevcut araç bilgileri ve müşteri bağlantısı güncellendi."
                      : "Mevcut araç bilgileri güncellendi."}
                </p>
                {saveResult.catalogLinked && (
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-primary/10 px-2 py-1 text-[11px] font-medium text-primary-strong">
                    <CheckCircle2 className="size-3 shrink-0" />
                    Şase eşleşti — araca uygun parçalar araç kabulünde hazır
                  </p>
                )}
                <Link href={`/vehicles/${saveResult.vehicleId}`} className="mt-3 flex text-sm font-medium text-primary hover:underline">
                  Aracı görüntüle
                </Link>
              </div>
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardContent className="py-6">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-md bg-primary/10 text-primary-strong">
                  <ClipboardList className="size-5" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">Sıradaki adım: Araç kabulü</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">
                    Kilometre, müşteri şikayeti, fotoğraflar, hasar ve onay bilgilerini tamamlayın.
                  </p>
                </div>
              </div>
              <Button variant="foreground" size="lg" asChild className="shrink-0 gap-2">
                <Link href={saveResult.intakeUrl}>
                  Araç Kabulüne Devam Et
                  <ArrowRight className="size-4" />
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>

        <Button
          variant="outline"
          onClick={() => {
            setSaveResult(null)
            setStep("upload")
            setImagePreview(null)
            setOcrResult(null)
            setOcrLogId(null)
            setOcrProvider(null)
            setConfirmedFields({})
          }}
        >
          Yeni Ruhsat Oku
        </Button>
      </div>
    )
  }

  function handleDrop(e: React.DragEvent<HTMLDivElement>) {
    e.preventDefault()
    const file = e.dataTransfer.files[0]
    if (file) handleFileSelected(file)
  }

  if (step === "processing") {
    return (
      <Card>
        <CardContent className="py-16">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="size-16 rounded-full bg-primary/10 text-primary-strong flex items-center justify-center animate-pulse">
              <ScanLine className="size-8" />
            </div>
            <div>
              <h3 className="text-lg font-semibold text-foreground">Ruhsat okunuyor...</h3>
              <p className="text-sm text-muted-foreground mt-1">Lütfen bekleyin, fotoğraf analiz ediliyor</p>
            </div>
          </div>
        </CardContent>
      </Card>
    )
  }

  if ((step === "confirm" || step === "saving") && ocrResult) {
    return (
      <div className="space-y-5">
        <Alert variant="warning">
          <AlertTriangle />
          <AlertTitle>
            Ruhsat okuma sonucu otomatik öneridir. Lütfen bilgileri kontrol edip onaylayın.
          </AlertTitle>
          <AlertDescription>
            Hatalı alanları düzelttikten sonra &quot;Onayla ve Kaydet&quot; butonuna basın.
          </AlertDescription>
        </Alert>

        {ocrProvider && (
          <Alert variant="info" role="status">
            <Info />
            <AlertDescription>Okuma servisi: <strong>{PROVIDER_LABELS[ocrProvider] || ocrProvider}</strong></AlertDescription>
          </Alert>
        )}

        {imagePreview && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm font-semibold">Yüklenen Ruhsat</CardTitle>
            </CardHeader>
            <CardContent>
              <Image
                src={imagePreview}
                alt="Ruhsat fotoğrafı"
                width={1200}
                height={600}
                unoptimized
                className="max-h-48 rounded-md border border-border object-contain"
              />
            </CardContent>
          </Card>
        )}

        <Card>
          <CardHeader>
            <CardTitle className="text-sm font-semibold flex items-center gap-2">
              <CheckCircle2 className="size-4 text-foreground" />
              Okunan Bilgiler
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {FIELD_CONFIGS.map((field) => {
                const lowConf = isLowConfidence(field.key)
                return (
                  <div
                    key={field.key}
                    className={`space-y-2 ${field.key === "phone" ? "sm:col-span-2" : ""}`}
                  >
                    <Label htmlFor={field.key} className="flex items-center">
                      {field.label}
                      {field.required && <span className="text-foreground ml-0.5">*</span>}
                      <ConfidenceIndicator confidence={getFieldConfidence(field.key)} />
                    </Label>
                    <Input
                      id={field.key}
                      type={field.key === "phone" ? "tel" : "text"}
                      inputMode={field.key === "phone" ? "tel" : undefined}
                      value={confirmedFields[field.key] || ""}
                      onChange={(e) => handleInputChange(field.key, field.key === "phone" ? formatPhoneTR(e.target.value) : field.uppercase ? e.target.value.toUpperCase() : e.target.value)}
                      placeholder={field.placeholder}
                      required={field.required}
                      tone={lowConf ? "warning" : "default"}
                    />
                    {field.helperText && (
                      <p className="text-xs text-muted-foreground">{field.helperText}</p>
                    )}
                    {lowConf && (
                      <p className="text-xs text-foreground flex items-center gap-1">
                        <AlertTriangle className="size-3 text-warning-strong" />
                        Düşük güven oranı — lütfen bu alanı dikkatle kontrol edin
                      </p>
                    )}
                  </div>
                )
              })}
            </div>
          </CardContent>
        </Card>

        {error && (
          <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
        )}

        <div className="flex flex-col sm:flex-row gap-3">
          <Button variant="foreground"
            onClick={handleConfirm}
            disabled={LOADING_STEPS.includes(step) || (confirmedFields.phone || "").replace(/\D/g, "").length < 10}
            className="gap-2"
          >
            {LOADING_STEPS.includes(step) ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Kaydediliyor...
              </>
            ) : (
              <>
                Onayla ve Kaydet
                <ArrowRight className="size-4" />
              </>
            )}
          </Button>
          <Button
            variant="outline"
            disabled={LOADING_STEPS.includes(step)}
            onClick={() => {
              setStep("upload")
              setImagePreview(null)
              setOcrResult(null)
            }}
          >
            Yeniden Oku
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-5">
      {scannerOpen && (
        <RegistrationScanner
          onCapture={(file) => {
            setScannerOpen(false)
            handleFileSelected(file)
          }}
          onClose={() => setScannerOpen(false)}
        />
      )}
      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <Card>
        <CardContent className="py-8">
          <div
            className="flex flex-col items-center gap-4 text-center"
            onDragOver={(e) => e.preventDefault()}
            onDrop={handleDrop}
          >
            <Button variant="foreground"
              type="button"
              size="lg"
              className="w-full max-w-md gap-2"
              onClick={() => setScannerOpen(true)}
            >
              <Camera className="size-5" />
              Kamera ile Tara
            </Button>
            <div className="flex items-center gap-3 w-full max-w-md">
              <div className="flex-1 h-px bg-border" />
              <span className="text-xs text-muted-foreground">veya dosyadan</span>
              <div className="flex-1 h-px bg-border" />
            </div>

            <div
              className="w-full max-w-md rounded-md border-2 border-dashed border-border bg-muted/50 p-8 cursor-pointer hover:bg-muted/60 hover:bg-primary/5 transition-colors"
              onClick={() => fileInputRef.current?.click()}
            >
              <div className="flex flex-col items-center gap-3">
                <div className="size-14 rounded-full bg-primary/10 text-primary-strong flex items-center justify-center">
                  <Upload className="size-7" />
                </div>
                <div>
                  <p className="text-sm font-medium text-foreground">Galeriden veya dosyadan yükleyin</p>
                  <p className="text-xs text-muted-foreground mt-1">
                    Ruhsatın ön yüzünü net seçin
                  </p>
                </div>
              </div>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0]
                if (file) handleFileSelected(file)
              }}
            />

            <Button
              variant="outline"
              className="gap-2"
              onClick={() => fileInputRef.current?.click()}
            >
              <Upload className="size-4" />
              Dosyadan Yükle
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-semibold">Bilgilendirme</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <div className="flex items-start gap-2">
            <ScanLine className="size-4 text-muted-foreground mt-0.5 shrink-0" />
            <span>Kamera ile tarayın: ruhsat otomatik algılanıp çerçeveye oturunca çekilir. Dilerseniz dosyadan da yükleyebilirsiniz.</span>
          </div>
          <div className="flex items-start gap-2">
            <CheckCircle2 className="size-4 text-muted-foreground mt-0.5 shrink-0" />
            <span>Okunan bilgiler kaydedilmeden önce onayınıza sunulur.</span>
          </div>
          <div className="flex items-start gap-2">
            <AlertTriangle className="size-4 text-muted-foreground mt-0.5 shrink-0" />
            <span>Otomatik okuma hatalı olabilir. Lütfen tüm alanları kontrol edin.</span>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
