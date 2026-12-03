"use client"

import { useEffect, useRef, useState } from "react"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group"
import {
  Autocomplete,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteContent,
  AutocompleteList,
  AutocompleteItem,
  AutocompleteEmpty,
} from "@/components/ui/autocomplete"
import { Info, PackageSearch, Search, XIcon, Plus, PencilLine, TriangleAlert, Store } from "lucide-react"
import { Button } from "@/components/ui/button"
import { useBottomSheetKeyboard } from "@/components/shared/bottom-sheet"
import type { InputSize } from "@/components/ui/input"
import { VehicleFitToggle } from "@/components/parts/vehicle-fit-toggle"
import { formatTRY } from "@/lib/format"
import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import { BAKIMX_SUGGESTION_LIMIT, useBakimxProductSearch } from "@/lib/parts/bakimx-client"
import { useGetirbakimSearch } from "@/lib/parts/getirbakim/client"
import { GETIRBAKIM_SUGGESTION_LIMIT } from "@/lib/parts/getirbakim/types"
import { GetirbakimUnavailableNote } from "@/components/parts/getirbakim-unavailable-note"
import { BranchClosedSessionNote } from "@/components/branches/branch-closed-session-note"
import { GetirbakimProductRow } from "@/components/parts/getirbakim-product-row"
import { isGetirbakimSelectable } from "@/lib/parts/getirbakim-item"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import { bakimxStockLabel } from "@/lib/parts/bakimx-item"
import { formatDiscountLabel } from "@/lib/parts/bakimx-price"
import {
  buildPartSuggestions,
  suggestionKey,
  suggestionLabel,
  suggestionMatchesVehicle,
  type PartSuggestion,
  type StockPartLite,
} from "@/lib/parts/suggestions"
import { branchFetch, isBranchClosedSessionError } from "@/lib/branches/branch-closed-fetch"
import { useDebouncedValue } from "@/hooks/use-debounced-value"

const TECDOC_SEARCH_DEBOUNCE_MS = 300
const STOCK_SEARCH_DEBOUNCE_MS = 300
/** TecDoc/stok aramasının en az karakter eşiği (filtre varsa TecDoc'ta aşılır). */
const MIN_QUERY_LEN = 2

/** Alt sayfa içinde liste girdinin altında kalır; yalnız yatayda kaydırılır. */
export const SHEET_COLLISION = { side: "none", align: "shift", fallbackAxisSide: "none" } as const

/**
 * "Parça adı" alanı: serbest metin + üç kaynakta canlı arama — araç kataloğa
 * bağlıysa cache'lenmiş TecDoc parçaları (numara/ad/marka/kategori; boşlukla
 * ayrılan terimler AND'lenir, bkz. searchVehicleArticles), BakımX ürün kataloğu
 * ve atölyenin kendi stok kartları. Yazarken free-text `onNameChange` ile
 * korunur (katalogda olmayan ad da yazılabilir); bir öneri seçilince ilgili
 * `onSelect*` geri çağırımı satırı doldurur. autoHighlight → Enter ilk sonucu
 * seçer.
 *
 * BakımX ve stok aramaları araç kataloğa bağlı OLMASA DA çalışır (BakımX
 * ürünleri araçtan bağımsız); yalnız üçü de kapalıysa bileşen düz Input'a düşer.
 */
export function PartSearchInput({
  value,
  sku,
  vehicleTypeId,
  supplierId,
  categoryId,
  disabled,
  placeholder,
  size = "default",
  plain,
  onNameChange,
  onSelectArticle,
  onCommit,
  onClear,
  showClear,
  onSearchClick,
  searchDisabled,
  searchTitle,
  showCreate,
  createLabel = "Oluştur",
  onCreate,
  onCreateEdit,
  refreshSignal,
  onResultsCount,
  onShowDetail,
  onSelectStockPart,
  onSelectBakimxProduct,
  onSelectGetirbakimProduct,
  askGetirbakimSource = false,
  collisionBoundary,
  collisionPadding,
  stayBelow,
  sessionClosed,
}: {
  /** Boundary verildiğinde yatay iç boşluk (varsayılan 5px listeyi girdiden dar yapar). */
  collisionPadding?: { top?: number; right?: number; bottom?: number; left?: number }
  /** Liste girdinin altında kalır (üste çevrilmez); yalnız `collisionBoundary` ile anlamlı. */
  stayBelow?: boolean
  /**
   * Önerilen listenin sığması gereken alan (varsayılan: görünüm penceresi).
   * Diyalogda gövde öğesi verilirse liste altbilgi düğmelerinin üstünde kalır.
   */
  collisionBoundary?: Element | null
  value: string
  /** Seçili parçanın numarası — input içinde öndeki mono çip olarak gösterilir. */
  sku?: string | null
  vehicleTypeId: number | null
  /** Marka filtresi (grid kolonu) — seçiliyse boş query'de bile arama tetiklenir. */
  supplierId?: number | null
  /** Kategori filtresi (grid kolonu) — seçiliyse boş query'de bile arama tetiklenir. */
  categoryId?: number | null
  disabled?: boolean
  placeholder?: string
  /**
   * Input ölçeği (docs/ui-control-sizing.md). Varsayılan: telefonda 44px, md+
   * 36px. Yoğun tablo satırı `compact` seçer; görünüm `className` ile ezilmez.
   */
  size?: InputSize
  /**
   * Composer düğmeleri: 🔍 ve X odağı alanda tutar (popup kapanmaz), X yalnız
   * alan doluyken görünür, seçili parça çipi gösterilmez.
   */
  plain?: boolean
  /** Yazarken çağrılır — YALNIZ yerel güncelleme (kaydetmez); katalog modunda arama sorgusu. */
  onNameChange: (name: string) => void
  onSelectArticle: (a: ArticleSearchResult) => void
  /**
   * Atölyenin kendi stok kartı seçildi (#181). Verilmezse stok kartları hiç
   * aranmaz — bileşenin eski davranışı korunur.
   */
  onSelectStockPart?: (p: StockPartLite) => void
  /**
   * BakımX katalog ürünü seçildi (BAK-35). Verilmezse BakımX hiç aranmaz —
   * kalemi yazamayan çağıran (ör. parça talebi) ürün de göstermemeli.
   */
  onSelectBakimxProduct?: (p: BakimxProductSummary) => void
  /**
   * GetirBakım ürünü seçildi. Verilmezse satırlar tıklanamaz. `stockPart`: aynı
   * parça numaralı atölye stok kartı (birleşik satır, #1149) ya da null.
   */
  onSelectGetirbakimProduct?: (p: GetirbakimProduct, stockPart: StockPartLite | null) => void
  /**
   * Stokta olmayan (`UNAVAILABLE`) GetirBakım satırları da seçilebilsin (#1149):
   * atölyenin kendi stoğunda olabilir. Varsayılan KAPALI — satırı doğrudan
   * GetirBakım kalemi olarak yazan çağıranlar (composer, parça formu) bunu
   * vermez; kaynak sorusunu soran yalnız `PartAddForm` ve "Kalemi düzenle"
   * araması (#1359).
   */
  askGetirbakimSource?: boolean
  /** Serbest-metin adı kalıcılaştır (yalnız katalogsuz modda blur'da; katalogda seçim kalıcılaştırır). */
  onCommit?: () => void
  /** Parça seçimini (ad/SKU/marka/kategori) temizler; showClear ile gösterilir. */
  onClear?: () => void
  showClear?: boolean
  /** 🔍 TecDoc picker'ı açar (input içinde arkadaki buton). */
  onSearchClick?: () => void
  searchDisabled?: boolean
  searchTitle?: string
  /** Composer'da (bare DEĞİL): dropdown'da her zaman görünen "Oluştur/Oluştur & Düzenle" aksiyonları. */
  showCreate?: boolean
  /**
   * Serbest-metin aksiyonunun fiili. Kalem ekleyen composer'da "Oluştur";
   * teknisyenin parça talebinde "Talep et" — eylem kalem değil talep yaratır.
   */
  createLabel?: string
  onCreate?: (name: string) => void
  onCreateEdit?: (name: string) => void
  /** Dışarıdan yeniden-arama sinyali: değeri değişince mevcut query yeniden sorgulanır (prefetch dolarken UI'ı tazelemek için). */
  refreshSignal?: number
  /** Her arama sonucu güncellemesinde sonuç sayısını bildirir (prefetch poll'unu erken durdurmak için). */
  onResultsCount?: (count: number) => void
  /** Verilirse sonuç satırında ⓘ çıkar → parça detay modalını açar (satırı SEÇMEDEN). */
  onShowDetail?: (a: ArticleSearchResult) => void
  /** Üst bileşenin kendi kataloğu aramasında kapalı-şube oturum reddi gördüğünü bildirir (#1381); tek not burada çizilir. */
  sessionClosed?: boolean
}) {
  // Composer'da dropdown/altında her zaman görünen Odoo-tarzı create aksiyonları.
  // bare (liste satırı) kullanımında showCreate geçilmez → hiç render edilmez.
  // (Düz fonksiyon olarak çağrılır — JSX component tag'i DEĞİL — render sırasında
  // component tanımlamaktan kaçınmak için; react-hooks/static-components.)
  // #1099 — alt sayfada (telefon) liste yukarı DÖNMEZ: klavye açılınca girdinin
  // altı kısa kalıyor ve Floating UI listeyi başlıkla girdi arasındaki dar şeride
  // çeviriyordu. Altta kalır, yüksekliği klavyenin üstüne kadar kalan alanla
  // (`--available-height`) sınırlanır.
  const inBottomSheet = useBottomSheetKeyboard() !== null

  function renderCreateActions(text: string) {
    const t = text.trim()
    if (!showCreate || !t) return null
    return (
      <div className="flex flex-col gap-0.5 border-t border-border p-1">
        {onCreate && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-start gap-2"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onCreate(t)}
          >
            <Plus className="size-4 text-primary" />
            <span>{createLabel} <span className="font-semibold">“{t}”</span></span>
          </Button>
        )}
        {onCreateEdit && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="justify-start gap-2 text-muted-foreground"
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onCreateEdit(t)}
          >
            <PencilLine className="size-4" />
            Oluştur &amp; Düzenle…
          </Button>
        )}
      </div>
    )
  }
  const canClear = !!(onClear && showClear && !disabled)
  // Input'un arkasındaki butonlar: 🔍 (katalog picker) + X (temizle).
  const trailing =
    onSearchClick || canClear ? (
      <InputGroupAddon align="inline-end">
        {onSearchClick && (
          <InputGroupButton
            size="icon-xs"
            aria-label="Katalogdan parça seç"
            title={searchTitle}
            onClick={onSearchClick}
            disabled={searchDisabled}
          >
            <Search />
          </InputGroupButton>
        )}
        {canClear && (
          <InputGroupButton size="icon-xs" aria-label="Temizle" onClick={onClear}>
            <XIcon />
          </InputGroupButton>
        )}
      </InputGroupAddon>
    ) : null
  // Seçili parça numarası — input içinde öndeki mono çip. Eklenti varsayılanda
  // `shrink-0`; uzun numara girdiyi sıfıra ezip sondaki düğmeleri kutudan
  // taşırmasın diye çip grubun en çok %40'ı kadar yer alır, sığmazsa küçülür ve
  // `…` ile biter (tam numara `title`'da, #887).
  const skuChip = sku ? (
    <InputGroupAddon align="inline-start" className="min-w-0 max-w-2/5 shrink pr-1">
      <span title={sku} className="min-w-0 truncate rounded bg-muted px-1 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">{sku}</span>
    </InputGroupAddon>
  ) : null
  const [query, setQuery] = useState(value)
  // Liste açık/kapalı durumu denetimli: GetirBakım seçimi kaynak penceresini açarken
  // liste kapatılır (telefon alt sayfasında açık kalıp ilk Escape'i yutuyordu, #1359).
  const [listOpen, setListOpen] = useState(false)
  const [results, setResults] = useState<ArticleSearchResult[]>([])
  const [stockResults, setStockResults] = useState<StockPartLite[]>([])
  const [tecdocSessionClosed, setTecdocSessionClosed] = useState(false)
  const [stockSessionClosed, setStockSessionClosed] = useState(false)
  // Dış `value` (kayıtlı ad / otomatik-doldur / seçim) query'yi güncellesin ama
  // arama TETİKLEMESİN — yoksa doldurulan ad tekrar aranıp liste geri açılır.
  const skipKey = useRef<string | null>(null)
  // onResultsCount'u ref'te tut: arama effect'inin deps'ini kirletmesin (çağıran
  // memoize etmese bile her render'da yeniden-fetch tetiklenmesin). Ref render'da
  // değil effect'te güncellenir (React Compiler render'da ref yazmayı yasaklar).
  const onResultsCountRef = useRef(onResultsCount)
  useEffect(() => {
    onResultsCountRef.current = onResultsCount
  }, [onResultsCount])

  const trimmedQuery = query.trim()
  const hasFilter = supplierId != null || categoryId != null
  // Süzgeç/yenileme sinyali de anahtarda: eskiden hepsi aynı 300 ms'yi bekliyordu.
  const tecdocKeyOf = (q: string) => `${q}|${supplierId ?? ""}|${categoryId ?? ""}|${refreshSignal ?? ""}`
  const tecdocKey = tecdocKeyOf(trimmedQuery)
  const tecdocEligible = vehicleTypeId != null && (trimmedQuery.length >= MIN_QUERY_LEN || hasFilter)
  const debouncedTecdocKey = useDebouncedValue(tecdocKey, tecdocEligible ? TECDOC_SEARCH_DEBOUNCE_MS : 0)
  const stockEnabled = !!onSelectStockPart
  const stockEligible = stockEnabled && trimmedQuery.length >= MIN_QUERY_LEN
  const debouncedStockQuery = useDebouncedValue(trimmedQuery, stockEligible ? STOCK_SEARCH_DEBOUNCE_MS : 0)

  useEffect(() => {
    // Dış value'yu iç query'ye senkronla (React↔prop senkronu; kaçınılmaz setState).
    if (value !== query) {
      skipKey.current = tecdocKeyOf(value.trim())
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery(value)
    }
    // yalnız dış value değişimini izler
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  useEffect(() => {
    if (skipKey.current !== null) {
      // Dış değerden gelen query aranmaz; gecikmeli anahtar yetişince de atlanır.
      if (skipKey.current === tecdocKey) return
      skipKey.current = null
    }
    if (vehicleTypeId == null) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTecdocSessionClosed(false)
      return
    }
    if (!tecdocEligible) {
      setResults([])
      setTecdocSessionClosed(false)
      onResultsCountRef.current?.(0)
      return
    }
    // Yazarken önceki cleanup isteği iptal eder; yalnız canlı ve gecikmeli anahtar eşitken ara.
    if (debouncedTecdocKey !== tecdocKey) return
    const controller = new AbortController()
    void (async () => {
      try {
        const qs = new URLSearchParams({ vehicleId: String(vehicleTypeId) })
        if (trimmedQuery.length >= MIN_QUERY_LEN) qs.set("q", trimmedQuery)
        if (supplierId != null) qs.set("supplierId", String(supplierId))
        if (categoryId != null) qs.set("categoryId", String(categoryId))
        const res = await branchFetch(`/api/tecdoc/articles/search?${qs.toString()}`, {
          signal: controller.signal,
        })
        const data = await res.json()
        if (controller.signal.aborted) return
        setTecdocSessionClosed(false)
        if (res.ok) {
          const arr = Array.isArray(data.articles) ? data.articles : []
          setResults(arr)
          onResultsCountRef.current?.(arr.length)
        }
      } catch (err) {
        /* arama hatası sessiz — yalnız kapalı-şube oturum reddi not olur (#1381) */
        if (!controller.signal.aborted && isBranchClosedSessionError(err)) setTecdocSessionClosed(true)
      }
    })()
    return () => controller.abort()
    // Tetikleyici yalnız anahtar çifti; trimmedQuery/süzgeçler anahtarın parçasıdır.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tecdocKey, debouncedTecdocKey, tecdocEligible, vehicleTypeId])

  // Atölyenin kendi stok kartlarında arama (#181). TecDoc aramasından BAĞIMSIZ:
  // araç kataloğa bağlı olmasa da stok kartları aranabilir olmalı — iş emri
  // araması bugüne dek kendi stoğumuzu hiç sorgulamıyordu.
  useEffect(() => {
    if (!stockEnabled) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setStockSessionClosed(false)
      return
    }
    if (trimmedQuery.length < MIN_QUERY_LEN) {
      setStockResults([])
      setStockSessionClosed(false)
      return
    }
    if (debouncedStockQuery !== trimmedQuery) return
    const controller = new AbortController()
    void (async () => {
      try {
        const res = await branchFetch(`/api/parts/search?q=${encodeURIComponent(trimmedQuery)}`, {
          signal: controller.signal,
        })
        const data = await res.json()
        if (controller.signal.aborted) return
        setStockSessionClosed(false)
        if (res.ok) setStockResults(Array.isArray(data.parts) ? data.parts : [])
      } catch (err) {
        /* stok araması sessizce boş kalır; yalnız kapalı-şube oturum reddi not olur (#1381) */
        if (!controller.signal.aborted && isBranchClosedSessionError(err)) setStockSessionClosed(true)
      }
    })()
    return () => controller.abort()
  }, [trimmedQuery, debouncedStockQuery, stockEnabled])

  // BakımX ürün kataloğu (BAK-35). TecDoc'tan BAĞIMSIZ: ürünler araçtan bağımsız
  // olduğu için araç kataloğa bağlı olmasa da aranır. Kapı kapalıysa hook boş
  // liste döner ve satırlar hiç render edilmez — hata gösterilmez (bkz.
  // bakimx-client.ts).
  const { products: bakimxResults, sessionClosed: bakimxSessionClosed } = useBakimxProductSearch({
    enabled: !!onSelectBakimxProduct,
    q: query,
    limit: BAKIMX_SUGGESTION_LIMIT,
    vehicleTypeId,
  })
  // GetirBakım: vitrin arama kutusu gibi (#755) — daha geniş grup, araca
  // uyanlar önce ve rozetli (sıralama buildPartSuggestions'ta), uymayanlar da
  // listede kalır.
  const {
    products: getirbakimResults,
    locked: getirbakimLocked,
    searching: getirbakimSearching,
    unavailable: getirbakimUnavailable,
    sessionClosed: getirbakimSessionClosed,
  } = useGetirbakimSearch({
    enabled: !!onSelectBakimxProduct || !!onSelectGetirbakimProduct,
    q: query,
    limit: GETIRBAKIM_SUGGESTION_LIMIT,
    vehicleTypeId,
  })
  const catalogSessionClosed =
    getirbakimSessionClosed || bakimxSessionClosed || tecdocSessionClosed || stockSessionClosed || !!sessionClosed

  // "Yalnız bu araca uyanlar" (#755): istemci tarafı süzgeç, yeni sorgu atmaz.
  // Varsayılan kapalı — her parça aranabilir kalır. Araç kataloğa bağlı
  // değilken süzgeç anlamsız; gizli bir süzgeç listeyi boşaltmasın.
  const [onlyFits, setOnlyFits] = useState(false)
  const allSuggestions = buildPartSuggestions(
    results,
    bakimxResults,
    stockResults,
    getirbakimResults,
    askGetirbakimSource,
  )
  const fittingCount = allSuggestions.filter(suggestionMatchesVehicle).length
  const fitFilterActive = onlyFits && vehicleTypeId != null
  const suggestions = fitFilterActive ? allSuggestions.filter(suggestionMatchesVehicle) : allSuggestions
  const showFitToggle =
    vehicleTypeId != null && (onlyFits || (fittingCount > 0 && fittingCount < allSuggestions.length))

  const plainActions = (inputValue: string) =>
    onSearchClick || (canClear && inputValue) ? (
      <InputGroupAddon align="inline-end">
        {onSearchClick && (
          <InputGroupButton
            size="icon-xs"
            aria-label={searchTitle ?? "Ara"}
            title={searchTitle}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onSearchClick}
            disabled={searchDisabled}
          >
            <Search />
          </InputGroupButton>
        )}
        {canClear && inputValue && (
          <InputGroupButton
            size="icon-xs"
            aria-label="Temizle"
            onMouseDown={(event) => event.preventDefault()}
            onClick={onClear}
          >
            <XIcon />
          </InputGroupButton>
        )}
      </InputGroupAddon>
    ) : null

  // Araç kataloğa bağlı değil VE ne BakımX ne stok araması var → arama yapacak
  // bir şey kalmaz, düz metin girişi + (composer'da) create aksiyonları.
  //
  // Stok/BakımX araması varsa düz input'a DÜŞÜLMEZ: katalogsuz araç, atölyenin
  // kendi stok kartlarının (#181) ve araçtan bağımsız BakımX ürünlerinin en çok
  // işe yaradığı durum. Bu erken dönüş yüzünden stok sonuçları hiç
  // görünmüyordu.
  if (vehicleTypeId == null && !onSelectStockPart && !onSelectBakimxProduct && !onSelectGetirbakimProduct) {
    if (plain) {
      return (
        <InputGroup size={size}>
          <InputGroupInput
            value={value}
            onChange={(e) => onNameChange(e.target.value)}
            onBlur={showCreate ? undefined : onCommit}
            onKeyDown={showCreate ? (e) => {
              if (e.key === "Enter" && value.trim()) {
                e.preventDefault()
                onCreate?.(value.trim())
              }
            } : undefined}
            placeholder={placeholder}
            disabled={disabled}
            title={value || undefined}
          />
          {plainActions(value)}
        </InputGroup>
      )
    }
    const inputGroup = (
      <InputGroup size={size}>
        {skuChip}
        <InputGroupInput
          value={value}
          onChange={(e) => onNameChange(e.target.value)}
          // Composer (showCreate): blur ekleme YAPMAZ (odak kaybında istenmeyen ekleme
          // olmasın). Liste satırı (bare): blur'da serbest metni kalıcılaştırır.
          onBlur={showCreate ? undefined : onCommit}
          onKeyDown={
            showCreate
              ? (e) => {
                  if (e.key === "Enter" && value.trim()) {
                    e.preventDefault()
                    onCreate?.(value.trim())
                  }
                }
              : undefined
          }
          placeholder={placeholder}
          disabled={disabled}
          title={value || undefined}
        />
        {trailing}
      </InputGroup>
    )
    if (!showCreate) return inputGroup
    return (
      <div className="w-full min-w-0 space-y-1.5">
        {inputGroup}
        {renderCreateActions(value)}
      </div>
    )
  }

  return (
    <Autocomplete
      items={suggestions}
      value={query}
      filter={null}
      autoHighlight
      open={listOpen}
      onOpenChange={setListOpen}
      openOnInputClick={supplierId != null || categoryId != null}
      itemToStringValue={suggestionLabel}
      onValueChange={(v: string) => {
        setQuery(v)
        onNameChange(v)
      }}
    >
      {plain ? (
        <AutocompleteInputGroup size={size}>
          <AutocompleteInput
            onKeyDown={(e) => {
              if (e.key === "Enter" && suggestions.length === 0 && query.trim()) {
                e.preventDefault()
                onCommit?.()
              }
            }}
            render={<InputGroupInput placeholder={placeholder} disabled={disabled} title={value || undefined} />}
          />
          {plainActions(query)}
        </AutocompleteInputGroup>
      ) : (
      <AutocompleteInputGroup size={size}>
        {skuChip}
        <AutocompleteInput
          onKeyDown={(e) => {
            // Sonuç yokken Enter → yazılan serbest metni kaydet (katalogda olmayan
            // parça). Sonuç varsa Enter'ı Autocomplete işler (autoHighlight → seçim).
            if (e.key === "Enter" && suggestions.length === 0 && query.trim()) {
              e.preventDefault()
              onCommit?.()
            }
          }}
          render={
            <InputGroupInput placeholder={placeholder} disabled={disabled} title={value || undefined} />
          }
        />
        {trailing}
      </AutocompleteInputGroup>
      )}
      {/* Kapalı-şube oturum reddi (#1345): girdinin altında, `sessionClosed` sürdükçe
          bağlı kalır — tuş vuruşunda yeniden duyurulmaz; popup portal'da olduğundan
          bağlantıya girdiden Tab ile ulaşılır. */}
      {catalogSessionClosed && <BranchClosedSessionNote className="mt-1.5" />}
      {((showCreate ? query.trim().length >= 1 : query.trim().length >= 2) ||
        supplierId != null ||
        categoryId != null) && (
        <AutocompleteContent
          collisionAvoidance={inBottomSheet || stayBelow ? SHEET_COLLISION : undefined}
          collisionBoundary={collisionBoundary ?? undefined}
          collisionPadding={collisionPadding}
          // Alt sayfada yer dar: liste esner, "Oluştur" eylemleri altta kırpılmadan kalır.
          className={inBottomSheet ? "flex flex-col" : undefined}
        >
          {showFitToggle && (
            <VehicleFitToggle
              pressed={onlyFits}
              onPressedChange={setOnlyFits}
              fitting={fittingCount}
              total={allSuggestions.length}
              // Odak input'ta kalsın: blur popup'ı kapatırdı.
              onMouseDown={(e) => e.preventDefault()}
              className="px-2 py-1.5"
            />
          )}
          {/* Kapalı oturumda "sonuç yok" yanıltır: aşağıdaki şube notu tek açıklamadır (#1355). */}
          {!catalogSessionClosed && (
            <AutocompleteEmpty className="flex-col gap-1.5">
              <span>{fitFilterActive ? "Bu araca uyan parça yok" : "Eşleşen parça yok"}</span>
              {onSearchClick && !searchDisabled && (
                <InputGroupButton
                  size="sm"
                  variant="outline"
                  // Input blur'ı popup'ı onClick'ten önce kapatmasın diye focus'u koru.
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={onSearchClick}
                >
                  <Search />
                  Katalogdan getir
                </InputGroupButton>
              )}
            </AutocompleteEmpty>
          )}
          <AutocompleteList className={inBottomSheet ? "min-h-0 flex-1" : undefined}>
            {(s: PartSuggestion) => (s.kind === "getirbakim" ? (
              <AutocompleteItem
                key={suggestionKey(s)}
                value={s}
                disabled={!onSelectGetirbakimProduct || !(askGetirbakimSource || isGetirbakimSelectable(s.product))}
                onClick={() => {
                  if (askGetirbakimSource || isGetirbakimSelectable(s.product)) {
                    onSelectGetirbakimProduct?.(s.product, s.stockPart)
                    if (askGetirbakimSource) setListOpen(false)
                  }
                }}
                className="block p-0 data-disabled:opacity-70"
              >
                <GetirbakimProductRow product={s.product} ownStock={s.stockPart} />
              </AutocompleteItem>
            ) : s.kind === "bakimx" ? (
              // BAK-35 — BakımX kataloğu: araca bağlı değil ama satılabilirliği ve
              // fiyatı bizde kayıtlı. Gösterilen tutar ATÖLYENİN ALIŞ fiyatıdır
              // (KDV hariç); etiketi kaldırmayın, satış fiyatı sanılırsa atölye
              // kendi marjını unutur. Tutar iskonto uygulanmış hâldir
              // (`displayPriceKurus`) — kaleme yazılanla birebir aynı, liste fiyatı
              // atölye yüzeyine çıkmaz (BAK-47 / BAK-58).
              <AutocompleteItem
                key={suggestionKey(s)}
                value={s}
                onClick={() => onSelectBakimxProduct?.(s.product)}
              >
                <span className="size-8 shrink-0 rounded bg-primary/10 flex items-center justify-center">
                  <Store className="size-4 text-primary" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.product.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    <span className="font-mono">{s.product.sku}</span>
                    {s.product.brandName && <> · {s.product.brandName}</>}
                    {s.product.categoryLabel && <> · {s.product.categoryLabel}</>}
                  </span>
                  <span className="block text-[11px] text-muted-foreground truncate">
                    <span className="font-semibold text-foreground">
                      Alış: {formatTRY(s.product.displayPriceKurus)}
                    </span>
                    <> · KDV hariç · {bakimxStockLabel(s.product)}</>
                    {/* İskontosuz atölyede boş string → satır bugünküyle birebir aynı. */}
                    {formatDiscountLabel(s.product.discountBps) && (
                      <span className="text-success-strong">
                        {" "}· {formatDiscountLabel(s.product.discountBps)}
                      </span>
                    )}
                  </span>
                </span>
              </AutocompleteItem>
            ) : s.kind === "stock" ? (
              // #181 — atölyenin kendi stok kartı: araca bağlı DEĞİL, ünlemle
              // ayrışsın ki kullanıcı listeden anlasın. Onay akışı çağıranda (#157).
              <AutocompleteItem
                key={suggestionKey(s)}
                value={s}
                onClick={() => onSelectStockPart?.(s.part)}
              >
                <span className="size-8 shrink-0 rounded bg-warning/15 flex items-center justify-center">
                  <TriangleAlert className="size-4 text-warning-strong" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{s.part.name}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    {s.part.sku && <span className="font-mono">{s.part.sku}</span>}
                    {s.part.brand && <> · {s.part.brand}</>}
                    <> · Stok: {s.part.stockQty} {s.part.unit}</>
                  </span>
                  <span className="block text-[11px] text-warning-strong">
                    Bu araca bağlı değil — kendi stok kartınız
                  </span>
                </span>
              </AutocompleteItem>
            ) : (() => { const a = s.article; return (
              <AutocompleteItem
                key={suggestionKey(s)}
                value={s}
                onClick={() => onSelectArticle(a)}
              >
                {a.imageUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={a.imageUrl}
                    alt=""
                    loading="lazy"
                    className="size-8 shrink-0 rounded object-contain bg-white border border-border/60"
                  />
                ) : (
                  <span className="size-8 shrink-0 rounded bg-muted flex items-center justify-center">
                    <PackageSearch className="size-4 text-muted-foreground/50" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="block truncate">{a.productName}</span>
                  <span className="block text-xs text-muted-foreground truncate">
                    <span className="font-mono">{a.articleNo}</span>
                    {a.supplierName && <> · {a.supplierName}</>}
                    {a.categoryName && <> · {a.categoryName}</>}
                  </span>
                  {/* OEM numarasıyla arandığında satırın neden çıktığı görünsün (#312). */}
                  {a.matchedOems.length > 0 && (
                    <span className="block text-[11px] text-muted-foreground truncate">
                      OEM: <span className="font-mono">{a.matchedOems.join(", ")}</span>
                    </span>
                  )}
                </span>
                {onShowDetail && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label="Parça detayı"
                    // Satır seçimini TETİKLEMEMELİ: mouseDown input'u blur edip
                    // popup'ı kapatırdı, click ise Autocomplete'in kendi seçim
                    // handler'ına baloncuklanırdı.
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={(e) => {
                      // stopPropagation yeter: buton düz bir DOM child, Base UI'ın
                      // seçim handler'ı AutocompleteItem üzerinde ve baloncuklanma
                      // ile tetikleniyor.
                      e.stopPropagation()
                      onShowDetail(a)
                    }}
                    className="shrink-0 text-muted-foreground"
                  >
                    <Info className="size-4" />
                  </Button>
                )}
              </AutocompleteItem>
            ) })())}
          </AutocompleteList>
          {getirbakimUnavailable && !getirbakimLocked && !getirbakimSearching && (
            <GetirbakimUnavailableNote className="border-t border-border" />
          )}
          {catalogSessionClosed && (
            // Görsel kopya (popup girdinin altındaki notu örter); duyuru ve klavye yolu
            // girdinin altındaki nottadır. mousedown input'u blur edip popup'ı kapatır ve
            // bağlantı tıklaması kaybolurdu; varsayılanı engellemek odağı inputta tutar.
            <div onMouseDown={(e) => e.preventDefault()}>
              <BranchClosedSessionNote announce={false} className="border-t border-border px-3 py-2" />
            </div>
          )}
          {renderCreateActions(query)}
        </AutocompleteContent>
      )}
    </Autocomplete>
  )
}
