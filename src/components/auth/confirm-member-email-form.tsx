"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { CheckCircle2, MailCheck } from "lucide-react"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { BrandSpinner } from "@/components/shared/brand-spinner"

const FALLBACK_ERROR = "E-posta doğrulanamadı. Lütfen tekrar deneyin."
const NETWORK_ERROR = "Bağlantı kurulamadı. İnternetinizi kontrol edip tekrar deneyin."

/**
 * Üye e-postası doğrulama onayı (#1447). Adres yalnız bu düğmeyle gelen POST
 * ile hesaba bağlanır; sayfanın açılması tek başına bir şey yazmaz.
 */
export function ConfirmMemberEmailForm({
  token,
  email,
  workshopName,
  username,
  replacesExisting,
}: {
  token: string
  email: string
  workshopName: string
  username: string | null
  /** Hesabın mevcut adresi bu adresle değişecek (#1448). */
  replacesExisting: boolean
}) {
  const [loading, setLoading] = useState(false)
  const [verified, setVerified] = useState(false)
  const [error, setError] = useState("")
  const successHeading = useRef<HTMLHeadingElement>(null)

  // Başarı görünümü yerini alınca odak düğmeyle birlikte kaybolurdu: yeni
  // başlığa taşınır, ekran okuyucu da sonucu `role="status"` ile duyurur.
  useEffect(() => {
    if (verified) successHeading.current?.focus()
  }, [verified])

  async function confirm() {
    setError("")
    setLoading(true)
    try {
      const res = await fetch("/api/auth/confirm-member-email", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      })
      const data: unknown = await res.json().catch(() => null)
      if (res.ok && data && typeof data === "object" && "ok" in data && data.ok === true) {
        setVerified(true)
        return
      }
      const serverError =
        data && typeof data === "object" && "error" in data && typeof data.error === "string"
          ? data.error
          : ""
      setError(serverError || FALLBACK_ERROR)
    } catch {
      setError(NETWORK_ERROR)
    } finally {
      setLoading(false)
    }
  }

  if (verified) {
    return (
      <div role="status" aria-live="polite" className="space-y-6">
        <h1
          ref={successHeading}
          tabIndex={-1}
          className="text-2xl font-semibold tracking-tight text-foreground outline-none"
        >
          E-posta adresiniz doğrulandı
        </h1>
        <Alert variant="success">
          <CheckCircle2 />
          <AlertDescription>
            {replacesExisting
              ? username
                ? "Girişte ve şifre yenilemede artık bu adres kullanılır; kullanıcı adınızla girişiniz de sürer."
                : "Girişte ve şifre yenilemede artık bu adres kullanılır."
              : "Kullanıcı adınızla girişiniz aynen devam eder; şifrenizi unutursanız “Şifremi unuttum” ile yenileyebilirsiniz."}
          </AlertDescription>
        </Alert>
        <Button asChild variant="foreground" size="xl" className="w-full">
          <Link href="/login">Giriş sayfasına git</Link>
        </Button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">E-postanızı doğrulayın</h1>
        <p className="text-sm leading-6 text-muted-foreground">
          <strong className="break-all font-medium text-foreground">{email}</strong> adresini{" "}
          <strong className="font-medium text-foreground">{workshopName}</strong> hesabınıza
          {username ? (
            <>
              {" "}(kullanıcı adı: <strong className="font-medium text-foreground">{username}</strong>)
            </>
          ) : null}{" "}
          bağlamak üzeresiniz.
          {replacesExisting
            ? " Onayladığınızda hesabınızın mevcut e-posta adresi bu adresle değiştirilir."
            : null}
        </p>
      </div>

      {error ? (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Button
        type="button"
        variant="foreground"
        size="xl"
        disabled={loading}
        onClick={confirm}
        className="w-full"
      >
        {loading ? <BrandSpinner size={18} /> : <MailCheck className="size-4" />}
        {loading ? "Doğrulanıyor…" : "E-postamı doğrula"}
      </Button>

      <p className="text-center text-sm text-muted-foreground">
        Bu talebi siz yapmadıysanız bu sayfayı kapatabilirsiniz; adres hesabınıza bağlanmaz.
      </p>
    </div>
  )
}
