"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { ChevronRight, Search } from "lucide-react"
import { cn } from "@/lib/utils"
import { BrandSpinner } from "@/components/shared/brand-spinner"
import { Button } from "@/components/ui/button"
import { VehicleFitToggle } from "./vehicle-fit-toggle"
import { TecdocArticleRow, TECDOC_SOURCE_LABEL } from "./tecdoc-article-row"
import { BakimxProductRow } from "./bakimx-product-row"
import { GetirbakimUnavailableNote } from "./getirbakim-unavailable-note"
import { BranchClosedSessionNote } from "@/components/branches/branch-closed-session-note"
import { GetirbakimProductRow } from "./getirbakim-product-row"
import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import type { ArticleSummary, CategoryMatch } from "@/lib/tecdoc/types"
import { fetchBakimxMatches } from "@/lib/parts/bakimx-client"
import { nestGetirbakimUnderArticles } from "@/lib/parts/getirbakim/match"
import { GETIRBAKIM_SOURCE_LABEL } from "@/lib/parts/getirbakim/labels"
import { getirbakimMatchesVehicle, sortGetirbakimByFit } from "@/lib/parts/getirbakim/fitment"

const EMPTY_GETIRBAKIM: GetirbakimProduct[] = []

/**
 * Parça seçicinin global arama sonuçları: KATEGORİLER (ağaçtan, client-side) +
 * PARÇALAR (TecDoc / RapidAPI) + BAKIMX ÜRÜNLERİ + GETİRBAKIM.
 *
 * TecDoc ve GetirBakım AYRI bölümlerde durur; parça no/OEM örtüşen GetirBakım
 * satırı TecDoc makalesinin altına yuvalanır. BakımX ile karıştırılmaz —
 * atölye stoğu bizim depomuz sanmasın.
 *
 * GetirBakım satırları araca uyuma göre sıralıdır (tam → muhtemel → diğer,
 * #755). "Yalnız bu araca uyanlar" açıkken BakımX bölümü (araçtan bağımsız) ve
 * uyumu bilinmeyen GetirBakım satırları gizlenir; TecDoc zaten araca scope'lu.
 * Süzgeç yalnız istemcide çalışır, yeni sorgu atmaz.
 */
export function TecdocSearchResults({
  query,
  categories,
  categoryOverflow,
  articles,
  searching,
  bakimxProducts,
  bakimxSearching,
  onBakimxSelect,
  getirbakimProducts,
  getirbakimSearching,
  getirbakimUnavailable,
  getirbakimSessionClosed,
  bakimxSessionClosed,
  onGetirbakimSelect,
  vehicleTypeId,
  brandFilter,
  onBrandFilterChange,
  onCategorySelect,
  onArticleSelect,
  onShowDetail,
}: {
  query: string
  categories: CategoryMatch[]
  /** searchCategoryTree limitinin dışında kalan eşleşme sayısı (0 ise not gösterilmez). */
  categoryOverflow: number
  /** null: arama henüz tamamlanmadı (ilk yükleme). */
  articles: ArticleSearchResult[] | null
  searching: boolean
  /** BakımX katalog eşleşmeleri; `onBakimxSelect` yoksa bölüm hiç çıkmaz. */
  bakimxProducts?: BakimxProductSummary[]
  bakimxSearching?: boolean
  onBakimxSelect?: (p: BakimxProductSummary) => void
  getirbakimProducts?: GetirbakimProduct[]
  getirbakimSearching?: boolean
  /** GetirBakım'a ulaşılamadı (kapı kapalı DEĞİL) — grup yerinde kısa not çıkar (#1155). */
  getirbakimUnavailable?: boolean
  /** Kapalı-şube oturum reddi — grup yerinde kurtarma notu çıkar (#1345). */
  getirbakimSessionClosed?: boolean
  /** BakımX araması kapalı-şube oturum reddi aldı (#1355) — tek not, GetirBakım başlığı altında değil. */
  bakimxSessionClosed?: boolean
  onGetirbakimSelect?: (p: GetirbakimProduct) => void
  /** Rozet eşleşmesi araca bağlı ürünleri de kapsasın diye (BAK-46). */
  vehicleTypeId?: number | null
  brandFilter: string
  onBrandFilterChange: (v: string) => void
  onCategorySelect: (c: CategoryMatch) => void
  onArticleSelect: (a: ArticleSearchResult) => void
  onShowDetail?: (a: ArticleSummary) => void
}) {
  const [bakimxMatches, setBakimxMatches] = useState<Record<string, BakimxProductSummary>>({})
  // Hangi `articles` kümesi için reddedildiği tutulur: yeni sorgu eski bayrağı taşımaz.
  const [matchClosedFor, setMatchClosedFor] = useState<typeof articles>(null)
  const [onlyFits, setOnlyFits] = useState(false)
  const lastArticlesRef = useRef<typeof articles>(null)

  useEffect(() => {
    if (!articles?.length) return
    if (lastArticlesRef.current === articles) return

    lastArticlesRef.current = articles
    let active = true
    const articleNumbers = articles.map((a) => a.articleNo)
    void fetchBakimxMatches(articleNumbers, vehicleTypeId).then((result) => {
      if (!active) return
      setBakimxMatches(result.status === "ok" ? result.data : {})
      setMatchClosedFor(result.status === "session_closed" ? articles : null)
    })

    return () => {
      active = false
    }
  }, [articles, vehicleTypeId])

  const brands = useMemo(() => {
    if (!articles) return []
    const counts = new Map<string, number>()
    for (const a of articles) {
      if (!a.supplierName) continue
      counts.set(a.supplierName, (counts.get(a.supplierName) ?? 0) + 1)
    }
    // Çok parçalı marka önce; eşitlikte tr alfabetik.
    return [...counts.entries()]
      .map(([name, count]) => ({ name, count }))
      .sort((x, y) => y.count - x.count || x.name.localeCompare(y.name, "tr"))
  }, [articles])

  const visibleArticles = useMemo(() => {
    if (!articles) return null
    return brandFilter ? articles.filter((a) => a.supplierName === brandFilter) : articles
  }, [articles, brandFilter])

  // Süzgeç yalnız araç kataloğa bağlıyken anlamlı; araç değişip bağ koparsa
  // gizli bir süzgeç sonuçları boşaltmasın.
  const fitFilterActive = onlyFits && vehicleTypeId != null
  const allGetirbakim = getirbakimProducts ?? EMPTY_GETIRBAKIM
  const fittingGetirbakimCount = useMemo(
    () => allGetirbakim.filter(getirbakimMatchesVehicle).length,
    [allGetirbakim],
  )
  const visibleBakimx = onBakimxSelect && !fitFilterActive ? (bakimxProducts ?? []) : []
  const visibleGetirbakim = useMemo(() => {
    const sorted = sortGetirbakimByFit(allGetirbakim)
    return fitFilterActive ? sorted.filter(getirbakimMatchesVehicle) : sorted
  }, [allGetirbakim, fitFilterActive])
  const getirbakimLayout = useMemo(
    () => nestGetirbakimUnderArticles(visibleArticles ?? [], visibleGetirbakim),
    [visibleArticles, visibleGetirbakim],
  )
  const showFitToggle = vehicleTypeId != null && (fittingGetirbakimCount > 0 || onlyFits)
  const sessionClosed = !!getirbakimSessionClosed || !!bakimxSessionClosed || (matchClosedFor != null && matchClosedFor === articles)
  // "Sonuç yok" ancak BÜTÜN bölümler boşken doğrudur. TecDoc araması hiç
  // çalışmamış olabilir (araç kataloğa bağlı değil → `articles` null kalır); o
  // durumda karar yalnız katalog taraflarına bakar.
  const anyPending = searching || !!bakimxSearching || !!getirbakimSearching
  const nothingFound =
    categories.length === 0 &&
    visibleBakimx.length === 0 &&
    visibleGetirbakim.length === 0 &&
    (visibleArticles == null ? !!onBakimxSelect : visibleArticles.length === 0)

  return (
    <div>
      {sessionClosed && <BranchClosedSessionNote className="px-4 py-2" />}

      {showFitToggle && (
        <VehicleFitToggle
          pressed={onlyFits}
          onPressedChange={setOnlyFits}
          fitting={fittingGetirbakimCount}
          total={allGetirbakim.length}
          noun={`${GETIRBAKIM_SOURCE_LABEL} ürünü`}
          className="border-border/60 px-4 py-2"
        />
      )}

      {categories.length > 0 && (
        <section>
          <SectionHeading>Kategoriler ({categories.length + categoryOverflow})</SectionHeading>
          {/* Satır hover'ı köşeli kabuğa değmesin: liste 4px içeride (#889). */}
          <div className="px-1">
          {categories.map((c) => (
            <Button
              key={`${c.node.id}-${c.path}`}
              type="button"
              variant="ghost"
              size="row"
              onClick={() => onCategorySelect(c)}
              className="w-full justify-between gap-2"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm truncate">{c.node.name}</span>
                {c.path && (
                  <span className="block text-xs text-muted-foreground truncate">{c.path}</span>
                )}
              </span>
              <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
            </Button>
          ))}
          </div>
          {categoryOverflow > 0 && (
            <p className="px-4 py-2 text-xs text-muted-foreground">
              +{categoryOverflow} kategori daha — aramayı daraltın.
            </p>
          )}
        </section>
      )}

      {searching && visibleArticles == null && (
        <div className="flex justify-center py-8">
          <BrandSpinner />
        </div>
      )}

      {visibleArticles != null && visibleArticles.length > 0 && (
        <section>
          <SectionHeading>
            {TECDOC_SOURCE_LABEL} ({visibleArticles.length}
            {searching ? "…" : ""})
          </SectionHeading>
          {brands.length > 1 && (
            <div className="flex flex-wrap gap-1.5 px-3 pb-2">
              <BrandChip active={!brandFilter} onClick={() => onBrandFilterChange("")}>
                Tüm markalar
              </BrandChip>
              {brands.map((b) => (
                <BrandChip
                  key={b.name}
                  active={brandFilter === b.name}
                  onClick={() => onBrandFilterChange(brandFilter === b.name ? "" : b.name)}
                >
                  {b.name} <span className="text-muted-foreground">{b.count}</span>
                </BrandChip>
              ))}
            </div>
          )}
          {visibleArticles.map((a) => (
            <TecdocArticleRow
              key={a.tecdocArticleId}
              article={a}
              context={a.categoryName || null}
              matchedOems={a.matchedOems}
              bakimxMatch={bakimxMatches[a.articleNo] || null}
              getirbakimMatches={getirbakimLayout.nested[a.tecdocArticleId]}
              onSelect={() => onArticleSelect(a)}
              onGetirbakimSelect={onGetirbakimSelect}
              onShowDetail={onShowDetail}
            />
          ))}
        </section>
      )}

      {visibleBakimx.length > 0 && (
        <section>
          <SectionHeading>
            BakımX Ürünleri ({visibleBakimx.length}
            {bakimxSearching ? "…" : ""})
          </SectionHeading>
          {visibleBakimx.map((p) => (
            <BakimxProductRow key={p.id} product={p} onSelect={() => onBakimxSelect?.(p)} />
          ))}
        </section>
      )}

      {getirbakimLayout.standalone.length > 0 && (
        <section>
          <SectionHeading>
            {GETIRBAKIM_SOURCE_LABEL} ({getirbakimLayout.standalone.length}
            {getirbakimSearching ? "…" : ""})
          </SectionHeading>
          {getirbakimLayout.standalone.map((p) => (
            <GetirbakimProductRow
              key={`gb-${p.id}`}
              product={p}
              onSelect={onGetirbakimSelect ? () => onGetirbakimSelect(p) : undefined}
            />
          ))}
        </section>
      )}

      {getirbakimUnavailable && !sessionClosed && !getirbakimSearching && (
        <section>
          <SectionHeading>{GETIRBAKIM_SOURCE_LABEL}</SectionHeading>
          <GetirbakimUnavailableNote className="px-4" />
        </section>
      )}

      {!anyPending && !sessionClosed && nothingFound && (
        <div className="px-4 py-8 text-center space-y-2">
          <Search className="size-5 mx-auto text-muted-foreground/50" />
          <p className="text-sm text-muted-foreground">
            &ldquo;{query}&rdquo; için {fitFilterActive ? "bu araca uyan " : ""}sonuç bulunamadı.
          </p>
          {/* Kapsam notu yalnız TecDoc araması GERÇEKTEN çalıştıysa doğrudur;
              araç kataloğa bağlı değilken (`articles` null) yanıltıcı olurdu. */}
          {visibleArticles != null && (
            <p className="text-xs text-muted-foreground max-w-xs mx-auto">
              Parça araması, kataloğa daha önce çekilmiş parçalarda yapılır; OEM numarası ise
              detayı bir kez açılmış parçalarda aranır. Aradığınız parçayı kategorilerden
              ilerleyerek getirebilirsiniz.
            </p>
          )}
        </div>
      )}

      {/* Kategori eşleşmesi var ama hiç parça yok: kullanıcı çıkmaz sokakta
          kalmasın diye aynı kapsam notunu daha kısa göster. */}
      {!anyPending && !sessionClosed && categories.length > 0 && visibleBakimx.length === 0 && visibleArticles != null && visibleArticles.length === 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          Bu aramayla eşleşen kayıtlı parça yok — yukarıdaki kategoriye girerek parçaları
          getirebilirsiniz.
        </p>
      )}
    </div>
  )
}

function SectionHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="px-4 pt-3 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
      {children}
    </h3>
  )
}

function BrandChip({
  active,
  onClick,
  children,
}: {
  active: boolean
  onClick: () => void
  children: React.ReactNode
}) {
  return (
    <Button
      type="button"
      // Seçili çip dolu birincil (#889: durum variant'la, zemin className'le
      // boyanmaz); sayaç gibi alt öğeler de dolgu üstünde okunur.
      variant={active ? "foreground" : "outline"}
      size="xs"
      onClick={onClick}
      aria-pressed={active}
      className={cn("max-w-[12rem] truncate", active && "[&_span]:text-primary-foreground")}
    >
      {children}
    </Button>
  )
}
