import { Button } from "@/components/ui/button"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"
import { cn } from "@/lib/utils"

/**
 * Bayat kapalı-şube oturumunda bir okuma isteği kurtarma reddiyle bittiğinde (#1345)
 * yerinde gösterilen satır: kurtarma metni + tam sayfa yüklemeyle `/`'e giden bağlantı
 * (layout'un kapalı şube kurtarması oturumu açık şubeye geçirir).
 *
 * `announce={false}`: aynı not başka bir yerde zaten `role="alert"` ile duyuruluyorsa
 * (ör. arama popup'ındaki görsel kopya) ikinci kez okunmasın.
 */
export function BranchClosedSessionNote({
  className,
  announce = true,
}: {
  className?: string
  announce?: boolean
}) {
  return (
    <p role={announce ? "alert" : undefined} className={cn("text-sm text-destructive-strong", className)}>
      {BRANCH_CLOSED_SESSION_MESSAGE}{" "}
      <Button asChild variant="link" size="inline">
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- tam sayfa yükleme şart: layout'un kapalı şube kurtarması yalnız böyle çalışır (#1304) */}
        <a href="/">
          {/* Kırmızı metinden yalnız renkle ayrışmasın: kalıcı alt çizgi (Button'a ölçü/şekil sınıfı eklemeden). */}
          <span className="underline underline-offset-4">Ana sayfaya git</span>
        </a>
      </Button>
    </p>
  )
}
