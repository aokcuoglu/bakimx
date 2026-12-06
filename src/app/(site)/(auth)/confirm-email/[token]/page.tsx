import type { Metadata } from "next"
import Link from "next/link"
import { TriangleAlert } from "lucide-react"
import { AuthVisualPanel } from "@/components/auth/auth-visual-panel"
import { ConfirmMemberEmailForm } from "@/components/auth/confirm-member-email-form"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { CONFIRM_MEMBER_EMAIL_MESSAGES } from "@/lib/member-email-verification"
import { loadMemberEmailVerificationByToken } from "@/lib/member-email-verification-service"

export const metadata: Metadata = {
  title: "E-posta Doğrulama",
  description: "BakımX hesabınıza eklenen e-posta adresini doğrulayın.",
}

const FAILURE_TITLES = {
  invalid: "Bağlantı geçersiz",
  expired: "Bağlantının süresi dolmuş",
  stale: "Bağlantı artık geçerli değil",
  email_taken: "Adres başka bir hesapta",
  revoked: "Bağlantı artık geçerli değil",
} as const

/**
 * Üye e-postası doğrulama sayfası (#1447). Sayfa YAZMAZ — adres yalnız
 * formdaki düğmeyle gelen POST ile hesaba bağlanır (e-posta istemcilerinin
 * bağlantı ön-yoklaması doğrulamayı kendiliğinden tamamlamasın).
 */
export default async function ConfirmMemberEmailPage({
  params,
}: {
  params: Promise<{ token: string }>
}) {
  const { token } = await params
  const view = await loadMemberEmailVerificationByToken(token)

  return (
    <div className="flex min-h-screen flex-col bg-muted lg:flex-row">
      <div className="lg:min-h-screen lg:w-[45%]">
        <AuthVisualPanel />
      </div>
      <main
        aria-label="E-posta doğrulama"
        className="flex flex-1 items-center justify-center p-6 lg:p-10"
      >
        <div className="w-full max-w-[440px]">
          {view.state === "valid" ? (
            <ConfirmMemberEmailForm
              token={token}
              email={view.email}
              workshopName={view.workshopName}
              username={view.username}
              replacesExisting={view.replacesExisting}
            />
          ) : (
            <div className="space-y-6">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {FAILURE_TITLES[view.state]}
              </h1>
              <Alert variant="warning">
                <TriangleAlert />
                <AlertDescription>{CONFIRM_MEMBER_EMAIL_MESSAGES[view.state]}</AlertDescription>
              </Alert>
              <Button asChild variant="foreground" size="xl" className="w-full sm:w-auto">
                <Link href="/login">Giriş sayfasına git</Link>
              </Button>
            </div>
          )}
        </div>
      </main>
    </div>
  )
}
