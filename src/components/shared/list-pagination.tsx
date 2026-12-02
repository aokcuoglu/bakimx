import Link from "next/link"
import { ChevronLeft, ChevronRight } from "lucide-react"
import { Button } from "@/components/ui/button"

/**
 * Sunucu tarafı sayfalı listelerin alt şeridi (#936, #1250): "1–25 / N <birim>",
 * Önceki / Sonraki bağlantıları ve "sayfa / toplam". `hrefFor` filtreleri
 * koruyan adresi kurar; 1. sayfa için `page` parametresini yazmaması beklenir.
 * Kayıt yoksa hiçbir şey çizmez. Telefonda sayı üstte, düğmeler kendi
 * satırında; `sm` ve üstünde tek satır.
 */

/** `computeCollectionPage` çıktısının şeridin okuduğu kısmı (yapısal). */
export type ListPageInfo = {
  page: number
  pageCount: number
  /** Ekrandaki ilk/son kaydın 1 tabanlı sırası. */
  from: number
  to: number
}

export function ListPagination({
  pageInfo,
  total,
  hrefFor,
  unit,
}: {
  pageInfo: ListPageInfo
  total: number
  hrefFor: (page: number) => string
  unit: string
}) {
  if (total === 0) return null

  return (
    <nav
      aria-label="Sayfalama"
      className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 print:hidden"
    >
      <p className="text-xs text-muted-foreground tabular-nums">
        {pageInfo.from}–{pageInfo.to} / {total} {unit}
      </p>
      <div className="flex items-center justify-between gap-2 sm:justify-start">
        {pageInfo.page > 1 ? (
          <Button variant="outline" asChild>
            <Link href={hrefFor(pageInfo.page - 1)} rel="prev">
              <ChevronLeft className="size-4" />
              Önceki
            </Link>
          </Button>
        ) : (
          <Button variant="outline" disabled>
            <ChevronLeft className="size-4" />
            Önceki
          </Button>
        )}
        <span className="text-xs text-muted-foreground tabular-nums">
          <span className="sr-only">Sayfa </span>
          {pageInfo.page} / {pageInfo.pageCount}
        </span>
        {pageInfo.page < pageInfo.pageCount ? (
          <Button variant="outline" asChild>
            <Link href={hrefFor(pageInfo.page + 1)} rel="next">
              Sonraki
              <ChevronRight className="size-4" />
            </Link>
          </Button>
        ) : (
          <Button variant="outline" disabled>
            Sonraki
            <ChevronRight className="size-4" />
          </Button>
        )}
      </div>
    </nav>
  )
}
