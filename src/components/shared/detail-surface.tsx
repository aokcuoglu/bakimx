import { useId, type ComponentType, type ReactNode } from "react"
import Link from "next/link"
import { ChevronRight } from "lucide-react"
import surface from "@/components/dashboard/surface.module.css"
import { cn } from "@/lib/utils"
import styles from "./detail-surface.module.css"

/**
 * Detay sayfası yüzeyi — paylaşılan (#1366). İş emri detayında doğdu (#848,
 * #913); müşteri, tahsilat, araç detayı ve servis pasaportu da bunu kullanır. Kalan detay sayfaları
 * `detail-surface-coverage.test.ts`teki `PENDING` listesinde.
 *
 * `"use client"` YOK: tahsilat detayı sunucu bileşeni. `dashboard/surface.tsx`
 * içeri alınmaz — KPI fontu için `next/font/google` yükler ve `bun test`te çöker;
 * yalnız CSS modülü kullanılır (`shared/plate.tsx` gibi).
 */

/**
 * Panel: kart dışında bölüm başlığı (22px) + ince halkalı (--surface-ring) beyaz kart. `count`
 * başlığın yanında soluk sayı, `aside` sağda bağlantı/hap (`DetailPanelLink`).
 */
export function DetailPanel({
  title,
  count,
  aside,
  className,
  children,
  bare = false,
  compactTitle = false,
}: {
  title: string
  count?: number
  aside?: ReactNode
  className?: string
  children: ReactNode
  /** true → içerik kendi kartlarını çizer. */
  bare?: boolean
  /**
   * true → başlık 16px (`panelTitleCompact`). Panel başka bir kartın/sihirbaz adımının
   * içinde gömülüyken başlığı çevresindeki adım başlığından büyük kalmasın (#1405).
   * Çağrı yerinden `[&_h3]:text-*` verilmez: modül sınıfı Tailwind sınıfını ezer.
   */
  compactTitle?: boolean
}) {
  // Bölgenin adı başlığın kendisi (`aria-labelledby`): ad iki kez yazılmaz, sayı da okunur.
  const titleId = useId()
  return (
    <section aria-labelledby={titleId} className={cn(surface.panel, styles.panel, className)}>
      <div className={surface.panelHead}>
        <h3 id={titleId} className={cn(surface.panelTitle, compactTitle && styles.panelTitleCompact)}>
          {title}
          {typeof count === "number" ? <span className={surface.panelMeta}>{count}</span> : null}
        </h3>
        {aside}
      </div>
      {bare ? children : <div className={surface.card}>{children}</div>}
    </section>
  )
}

/** Panel başlığının yanındaki bağlantı ("Araç Ekle", "Tahsilat Ekle"). */
export function DetailPanelLink({
  href,
  icon: Icon,
  children,
}: {
  href: string
  icon?: ComponentType<{ className?: string }>
  children: ReactNode
}) {
  return (
    <Link href={href} prefetch={false} className={styles.panelLink}>
      {Icon ? <Icon aria-hidden className="size-4 shrink-0" /> : null}
      {children}
    </Link>
  )
}

/** Etiket solda soluk, değer sağda; `stack` uzun metin için alt alta. */
export function DetailField({
  label,
  children,
  stack = false,
}: {
  label: string
  children: ReactNode
  stack?: boolean
}) {
  return (
    <div className={cn(styles.kv, stack && styles.kvStack)}>
      <div className={styles.kvLabel}>{label}</div>
      <div className={styles.kvValue}>{children}</div>
    </div>
  )
}

/** Kart içinde serbest içerik bloğu (not metni, açıklama). */
export function DetailBlock({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn(styles.block, className)}>{children}</div>
}

export function DetailEmpty({ children }: { children: ReactNode }) {
  return (
    <p data-slot="detail-empty" className={styles.emptyText}>
      {children}
    </p>
  )
}

export type DetailTone = "info" | "warning" | "success" | "destructive" | "neutral"

export function DetailPill({ tone, children }: { tone: DetailTone; children: ReactNode }) {
  return <span className={cn(surface.pill, surface[`tone-${tone}`])}>{children}</span>
}

/** Gruplu liste satırı: başlangıç + (başlık / alt satır / zaman) + son. */
export function DetailItem({
  href,
  start,
  title,
  sub,
  meta,
  end,
  chevron = Boolean(href),
}: {
  href?: string
  start?: ReactNode
  title: ReactNode
  sub?: ReactNode
  meta?: ReactNode
  end?: ReactNode
  chevron?: boolean
}) {
  const content = (
    <>
      {start ? <span className={styles.itemStart}>{start}</span> : null}
      <span className={styles.itemMain}>
        <span className={cn(styles.itemTitle, "block")}>{title}</span>
        {sub ? <span className={cn(styles.itemSub, "block")}>{sub}</span> : null}
        {meta ? <span className={cn(styles.itemMeta, "block")}>{meta}</span> : null}
      </span>
      {end || chevron ? (
        <span className={styles.itemEnd}>
          {end}
          {chevron ? <ChevronRight aria-hidden className={surface.chevron} /> : null}
        </span>
      ) : null}
    </>
  )
  if (href) {
    return (
      <Link href={href} prefetch={false} className={styles.item}>
        {content}
      </Link>
    )
  }
  return <div className={styles.item}>{content}</div>
}
