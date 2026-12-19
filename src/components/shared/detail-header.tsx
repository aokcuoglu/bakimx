"use client"

import { useId, useRef, type ComponentType, type ReactNode } from "react"
import Link from "next/link"
import { ChevronRight, Loader2, MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Plate } from "@/components/shared/plate"
import { detectPlate } from "@/lib/plate/country"
import { splitHeaderActions } from "@/lib/orders/header-actions"
import { cn } from "@/lib/utils"
import styles from "./detail-header.module.css"

type DetailHeaderActionBase = {
  key: string
  label: string
  tone: "primary" | "secondary" | "danger"
  icon?: ComponentType<{ className?: string }>
}

/**
 * Başlık aksiyonu: ya bir işleyici (`onClick`) ya da bir bağlantı (`href`).
 * Bağlantı aksiyonu gerçek bir `<a>` çizer (yeni sekmede açılabilir, önceden
 * yüklenir); pasif olamaz — gösterilemeyecekse diziye hiç eklenmez.
 */
export type DetailHeaderAction = DetailHeaderActionBase &
  (
    | {
        onClick: () => void
        href?: never
        /**
         * Aksiyon şu an yapılamıyor (ör. teslim için eksik fiyat). Gerekçe başlıkta
         * görünür metin olarak yazılmaz — başlık üç katmanını korur; ayrıntı ve çıkış
         * yolu Durum kartında (#913).
         */
        disabled?: boolean
        /**
         * Pasif birincil düğmenin nedeni (#913). Görünmez; düğmeye `aria-describedby`
         * ile bağlanır, ekran okuyucu düğmeyle birlikte okur.
         */
        disabledReason?: string
      }
    | { href: string; onClick?: never; disabled?: never; disabledReason?: never }
  )

/**
 * Detay sayfası başlığı — paylaşılan (#1365). Kullananlar: İş Emri
 * (`/orders/[id]`), Müşteri (`/customers/[id]`), Araç (`/vehicles/[id]`).
 *
 * Üç katman taşır ve bu ayrımı korumak başlığın okunabilirliğinin tamamı:
 *   kimlik  — (opsiyonel) breadcrumb + plaka rozeti / `leading` + başlık + alt satır + `meta`
 *   durum   — `pills`, yalnız okunacak haplar
 *   aksiyon — tek birincil buton + `⋯` taşma menüsü
 *
 * Aksiyonlar eskiden hepsi yan yana buton olarak çıkıyordu; rozetler de aynı
 * satırdaydı. Bu, bilgi ile eylemi görsel olarak eşitleyip hiyerarşiyi
 * bozuyordu. Artık yalnız birincil geçiş buton; kalanı menüye iner.
 * Sticky dip bar YOK (bkz. PR #86 konvansiyonu).
 *
 * `PageFrame` kaydındaki sayfalar (`SUB_PAGE_HEADERS`) breadcrumb'ı, telefon
 * geri bağlantısını ve `h1`'i zaten çizer: orada `backHref` verilmez (yol satırı
 * çizilmez) ve başlık ya hiç verilmez ya da `titleAs="h2"` ile verilir.
 * Rol/yetkiyle gizlenen aksiyon diziye hiç eklenmez — CSS ile saklanmaz.
 */
export function DetailHeader({
  plate,
  leading,
  title,
  titleAs = "h1",
  subline,
  backHref,
  backLabel = "Araç Kabulleri",
  crumbCurrent,
  pills,
  meta,
  actions = [],
  loading = false,
  rememberOpener,
  surface = "plain",
}: {
  /** Kimlik satırındaki plaka rozeti. */
  plate?: string
  /** Plaka yerine/yanında kimlik satırının başı (ör. müşteri türü rozetleri). */
  leading?: ReactNode
  title?: string
  /** `h2`: sayfanın `h1`'i PageFrame'de; başlık bölüm başlığı ölçeğinde çizilir. */
  titleAs?: "h1" | "h2"
  /** Başlığın altındaki bağlam metni (ör. müşteri · model yılı). */
  subline?: string
  /** Verilmezse breadcrumb hiç çizilmez (PageFrame'e kayıtlı sayfalar). */
  backHref?: string
  backLabel?: string
  /** Breadcrumb'ın son halkası; varsayılan plaka, yoksa başlık. */
  crumbCurrent?: string
  /** Durum / ödeme hapları — yalnız okunur. */
  pills?: ReactNode
  /** Kimlik bloğuna eklenen ek bilgi (ör. atanan usta, telefon) — hap değil, meta dilinde. */
  meta?: ReactNode
  actions?: DetailHeaderAction[]
  loading?: boolean
  /**
   * Aksiyon çalışmadan önce onu tetikleyen düğme bildirilir: birincil düğme ya da
   * `⋯` (menü öğesi menüyle birlikte DOM'dan kalkar). Aksiyon pencere açıyorsa
   * (İptal onayı, Yeniden Aç) kapanınca odak oraya döner (#913). Bağlantı
   * aksiyonlarında çağrılmaz — sayfa değişir, dönülecek pencere yok.
   */
  rememberOpener?: (opener: HTMLElement | null) => void
  /** `card`: ince halkalı (--surface-ring) beyaz kart (gri zeminli içerik alanında). */
  surface?: "plain" | "card"
}) {
  const { primary, overflow } = splitHeaderActions(actions)
  const hasActions = Boolean(primary) || overflow.length > 0
  const reasonId = useId()
  const overflowTriggerRef = useRef<HTMLButtonElement>(null)
  const primaryReason = primary?.disabled ? primary.disabledReason : undefined
  const TitleTag = titleAs
  const hasTitleRow = Boolean(plate) || Boolean(leading) || Boolean(title)
  const hasSubRow = Boolean(subline) || Boolean(pills) || Boolean(meta)
  const currentLabel = crumbCurrent ?? (plate ? detectPlate(plate).text : title)

  return (
    <header
      className={cn(
        styles.header,
        !backHref && styles.noCrumb,
        !hasSubRow && styles.noSub,
        surface === "card" && styles.card
      )}
    >
      {backHref ? (
        <nav aria-label="Sayfa yolu" className={styles.crumb}>
          <Link href={backHref} className={cn(styles.crumbLink, styles.hit)}>
            {backLabel}
          </Link>
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
          <span aria-current="page" className={styles.crumbCurrent}>
            {currentLabel}
          </span>
        </nav>
      ) : null}
      {hasTitleRow && (
        <div className={styles.titleRow}>
          {plate ? <Plate plate={plate} size="lg" /> : null}
          {leading}
          {title ? (
            <TitleTag className={cn(styles.title, titleAs === "h2" && styles.titleCompact)}>{title}</TitleTag>
          ) : null}
        </div>
      )}
      {hasActions && (
        <div className={styles.actions}>
          {primary && primary.href !== undefined && (
            <Button variant="default" size="lg" className="min-w-0 flex-1 sm:flex-none" asChild>
              <Link href={primary.href}>
                {primary.icon ? <primary.icon className="size-4" /> : null}
                {primary.label}
              </Link>
            </Button>
          )}
          {primary && primary.href === undefined && (
            <Button
              variant="default"
              size="lg"
              className="min-w-0 flex-1 sm:flex-none"
              onClick={(event) => {
                rememberOpener?.(event.currentTarget)
                primary.onClick()
              }}
              disabled={loading || primary.disabled}
              aria-describedby={primaryReason ? reasonId : undefined}
            >
              {loading ? (
                <Loader2 className="size-4 animate-spin" />
              ) : primary.icon ? (
                <primary.icon className="size-4" />
              ) : null}
              {primary.label}
            </Button>
          )}
          {primaryReason && (
            <span id={reasonId} className="sr-only">
              {primaryReason}
            </span>
          )}
          {overflow.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  ref={overflowTriggerRef}
                  type="button"
                  variant="secondary"
                  size="icon"
                  aria-label="Diğer işlemler"
                  disabled={loading}
                >
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-52">
                {overflow.map((a, i) => {
                  const Icon = a.icon
                  const isDanger = a.tone === "danger"
                  // Yıkıcı işlem menünün altında ve ayrık dursun ki
                  // yanlışlıkla dokunulmasın.
                  const needsSeparator = isDanger && i > 0 && overflow[i - 1].tone !== "danger"
                  if (a.href !== undefined) {
                    // Bağlantı menü öğesi: Radix öğesi `asChild` ile gerçek `<a>` olur,
                    // Enter/Space klavyeyle de gezinir.
                    return (
                      <div key={a.key}>
                        {needsSeparator && <DropdownMenuSeparator />}
                        <DropdownMenuItem
                          asChild
                          disabled={loading}
                          variant={isDanger ? "destructive" : "default"}
                          className="gap-2"
                        >
                          <Link href={a.href}>
                            {Icon && <Icon className="size-4" />}
                            {a.label}
                          </Link>
                        </DropdownMenuItem>
                      </div>
                    )
                  }
                  return (
                    <div key={a.key}>
                      {needsSeparator && <DropdownMenuSeparator />}
                      <DropdownMenuItem
                        onClick={() => {
                          rememberOpener?.(overflowTriggerRef.current)
                          a.onClick()
                        }}
                        disabled={loading || a.disabled}
                        variant={isDanger ? "destructive" : "default"}
                        className="gap-2"
                      >
                        {Icon && <Icon className="size-4" />}
                        {a.label}
                      </DropdownMenuItem>
                    </div>
                  )
                })}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
        </div>
      )}
      {hasSubRow && (
        <div className={styles.subline}>
          {subline ? <span className={styles.subText}>{subline}</span> : null}
          {pills}
          {meta}
        </div>
      )}
    </header>
  )
}

/**
 * Başlık `meta` satırında ikonlu bağlantı (telefon, e-posta). Uzun değer 390px'te
 * taşmaz: metin kırılır, ikon küçülmez. `href` `tel:` / `mailto:` gibi uygulama
 * dışı adres olduğu için düz `<a>`. Dokunma hedefi bağlantının kendisidir
 * (`--control-h`: telefonda 44px, md+ 36px) — `.hit` sözde öğesi KULLANILMAZ:
 * yan yana telefon ve e-posta hedefleri çakışır, yanlış dokunuş arama başlatırdı.
 */
export function DetailHeaderLink({
  href,
  icon: Icon,
  children,
}: {
  href: string
  icon?: ComponentType<{ className?: string }>
  children: ReactNode
}) {
  return (
    <a href={href} className="inline-flex min-h-(--control-h) min-w-0 max-w-full items-center gap-1 hover:text-primary">
      {Icon ? <Icon className="size-4 shrink-0" /> : null}
      <span className="min-w-0 break-all">{children}</span>
    </a>
  )
}
