"use client"

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react"
import { useRouter } from "next/navigation"
import { toast } from "sonner"
import { Alert, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { BottomSheet, HideOnSheetKeyboard } from "@/components/shared/bottom-sheet"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import surface from "@/components/dashboard/surface.module.css"
import { Input, type InputAppearance } from "@/components/ui/input"
import type { InputGroupAppearance } from "@/components/ui/input-group"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Separator } from "@/components/ui/separator"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import type { StockPartLite } from "@/lib/parts/suggestions"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { Plus, Minus, Trash2, Loader2, PackagePlus, PencilLine, Tags, PackageCheck, Wrench, ShoppingCart, ExternalLink, CheckCircle2, PackageSearch, Info, Check, Store, AlertTriangle, MoreHorizontal, ReceiptText, Truck, Search, ChevronDown } from "lucide-react"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { splitRowActions } from "@/lib/orders/row-actions"
import { PRICE_NOT_ENTERED, compactRowDetail } from "@/lib/orders/compact-row"
import { PurchaseDetailDialog } from "@/components/purchases/purchase-detail-dialog"
import { PartAddForm, type PartAddLineOptions, type PartPurchaseContext } from "@/components/parts/part-add-form"
import {
  fillFromBakimx,
  fillFromCatalogArticle,
  fillFromStock,
  type PartFill,
  type PartLineDraft,
} from "@/lib/parts/part-add-draft"
import { canReplaceItemIdentity, type ReplacementSource } from "@/lib/orders/item-replace"
import { cn } from "@/lib/utils"
import { Label } from "@/components/ui/label"
import { salePriceFollowsCost } from "@/lib/orders/external-labor-cost"
import { searchLaborItems } from "@/lib/labor/search"
import type { LaborCatalogRow } from "@/lib/labor/types"
import {
  Autocomplete,
  AutocompleteInput,
  AutocompleteContent,
  AutocompleteList,
  AutocompleteItem,
  AutocompleteEmpty,
} from "@/components/ui/autocomplete"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { formatTRY } from "@/lib/format"
import { procurementCancelAction, procurementCanRefresh, procurementPillTone, procurementStatusLabel } from "@/lib/external-procurement/presentation"
import { readCancellationResponse } from "@/lib/parts/supplier-price-responses"
import { formatItemAddedMessage } from "@/lib/orders/item-added-message"
import { MOTION, rowRemoveDelayMs } from "@/lib/motion"
import { reinsertRow, withoutPending } from "@/lib/orders/optimistic-rows"
import { kurusToLira, parseTRYToKurus } from "@/lib/money"
import { evaluateMoneyExpression } from "@/lib/money-expression"
import { isDivisibleOrderItemUnit, ORDER_ITEM_UNIT_LABELS, ORDER_ITEM_UNITS } from "@/lib/orders/quantity"
import { lineVatKurus, rowTaxBps } from "@/lib/orders/line-vat"
import {
  needsMarkup,
  purchaseMarginHint,
  purchaseMarginNoticeMessage,
  purchaseMarginPercent,
  purchaseMarginState,
  showsPurchaseCost,
  type PurchaseMarginState,
} from "@/lib/orders/purchase-margin"
import { isOrderLocked } from "@/lib/status-transitions"
import type { OrderStatus } from "@prisma/client"
import type { OrderItem } from "@/components/orders/order-management-panel"
import { useAddonAccess, useTecdocTypeId } from "@/components/billing/addon-access"
import { CatalogLockedNote } from "@/components/parts/tecdoc-part-picker"
import { formatTrDateTime } from "@/lib/format-date"
import { PartSearchInput } from "@/components/parts/part-search-input"
import { PartAttributeField } from "@/components/parts/part-attribute-field"
import { TecdocPartPicker, type PickerVehicle } from "@/components/parts/tecdoc-part-picker"
import { CatalogUnlinkedCard, VinLinkPrompt } from "@/components/parts/vin-link-prompt"
import { PartAttrOptionsProvider } from "@/components/parts/part-attr-options"
import { SupplierPriceDialog } from "@/components/parts/supplier-price-dialog"
import {
  getirbakimReplacementStep,
  shouldOpenSupplierPricesAfterAdd,
  type GetirbakimSourceChoice,
} from "@/lib/parts/getirbakim-source"
import { GetirbakimSourceDialog } from "@/components/parts/getirbakim-source-dialog"
import { ManualPartDialog, type ManualPartDraft } from "@/components/parts/manual-part-dialog"
import { OrderItemUnitCombobox } from "@/components/orders/order-item-unit-combobox"
import { PartDetailDialog, type PartDetailTarget } from "@/components/parts/part-detail-dialog"
import type { ArticleSearchResult } from "@/lib/tecdoc/catalog"
import type { BakimxProductSummary } from "@/lib/parts/bakimx-catalog"
import { bakimxLineItemFields } from "@/lib/parts/bakimx-item"
import { getirbakimLineItemFields } from "@/lib/parts/getirbakim-item"
import type { GetirbakimProduct } from "@/lib/parts/getirbakim/types"
import { createQuickPartAction } from "@/app/(app)/parts/actions"
import { useVehiclePartsPrefetch } from "@/lib/parts/use-vehicle-parts-prefetch"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"
import { UserFacingError, userErrorMessage } from "@/lib/user-error"

type ItemType = "part" | "labor" | "external_labor"
const TYPE_LABELS: Record<ItemType, string> = { part: "Yedek Parça", labor: "İşçilik", external_labor: "Dış İşçilik" }

// brandSupplierId: yalnız runtime — marka→kategori best-effort filtresi için
// seçili markanın TecDoc supplierId'sini taşır; ASLA persist edilmez.
// __partId: atölyenin kendi stok kartına bağ. Set edilirse sunucu stok düşümü
// yapar ve stok yetmezse eklemeyi TÜMÜYLE reddeder — bilinçli. BakımX kaleminde
// bu alan DAİMA boştur (bkz. lib/parts/bakimx-item.ts).
// __replaced: "Kalemi düzenle" modalında arama önerisiyle parçanın kimliği
// değiştirildi (#1339) — Kaydet kimliği (kaynak + bağlar + metin) birlikte yollar.
// __getirbakimChoice: değişim GetirBakım ürününden "Parça nereden gelecek?" ile
// seçildiyse seçilen yol (#1359); "order" Kaydet'ten sonra Tedarikçi fiyatlarını açar.
type Row = OrderItem & { __draft?: boolean; __saving?: boolean; tempId?: string; brandSupplierId?: number | null; __partId?: string | null; __replaced?: boolean; __getirbakimChoice?: GetirbakimSourceChoice }

// Satır-yerel arama filtresi (persist EDİLMEZ). Combobox seçimi buraya yazar;
// parça seçilince senkronlanır; satır temizlenince sıfırlanır.
type PartFilter = { supplierId?: number; supplierName?: string; categoryId?: number; categoryName?: string }

type OnCell = (row: Row, patch: Partial<Row>, opts?: { debounce?: boolean; localOnly?: boolean }) => void

// Satırda 2 sn görünen geçici onay işareti: yeni kalem eklendi mi, mevcut satır
// otosave ile kaydedildi mi — ikisi ayrı okunur (bkz. RowFlash).
type FlashKind = "saved" | "added"
const FLASH_LABELS: Record<FlashKind, string> = { saved: "Kaydedildi", added: "Eklendi" }

/**
 * Parça detay modalı açma isteği. Modal TEK örnek olarak PartsLaborGrid'de durur
 * (Autocomplete popup'ının içinde Dialog render etmek odak/portal çakışması
 * yaratıyor); açan taraf hedefi ve — seçim bağlamındaysa — seçme eylemini verir.
 */
type DetailRequest = { target: PartDetailTarget; onSelect?: () => void }
type OnShowDetail = (req: DetailRequest) => void

/**
 * KDV bağlamı (BAK-75). Girilen ve gösterilen tutar HER ZAMAN NET'tir; bu bağlam
 * yalnız satırın "+₺X KDV" ipucunda kullanılacak oranı ve tick açıldığında
 * belgeye standart oranı yazacak geri çağırımı taşır. Composer, masaüstü satırı
 * ve mobil kart aynı değeri buradan okur — on hücreden prop geçirmek yerine.
 */
type VatState = {
  /** Satır KDV ipucunda kullanılan oran (bps) — belgenin GERÇEK oranı; yoksa 0 (totals.ts ile aynı). */
  taxBps: number
  /**
   * Yeni (henüz tick'lenmemiş/kaydedilmemiş) satırın önizleme oranı: tick belgeye
   * standart %20'yi yazacaksa %20, aksi hâlde `taxBps`.
   */
  pendingTaxBps: number
  /** Satır başına KDV tick'i bu belgede anlamlı mı (teklifte değil — bkz. QuoteItemsEditor). */
  perLine: boolean
  /**
   * Yeni satırın KDV varsayılanı. İş emrinde `false` (BAK-75); teklifte belgenin
   * KDV oranı zaten tüm kalemlere işlediği için `true`.
   */
  defaultLiable: boolean
  /**
   * Belgede KDV oranı yokken bir satırın tick'i açılınca çağrılır: standart %20
   * belgeye yazılır. Olmazsa satırda "+₺20,00 KDV" yazarken Genel Toplam'a hiç
   * KDV girmez — ekranla hesap ayrışır.
   */
  ensureDocumentTax: () => void
}

const VatContext = createContext<VatState>({
  taxBps: 0,
  pendingTaxBps: 0,
  perLine: true,
  defaultLiable: false,
  ensureDocumentTax: () => {},
})

function useVat(): VatState {
  return useContext(VatContext)
}

/** Katalog parçası (arama sonucu / picker satırı) → modal hedefi. */
function toDetailTarget(
  a: { tecdocArticleId: number; productName: string; articleNo: string; supplierName: string },
  vehicle?: PickerVehicle
): PartDetailTarget {
  return {
    tecdocArticleId: a.tecdocArticleId,
    productName: a.productName,
    articleNo: a.articleNo,
    supplierName: a.supplierName,
    vehicleTypeId: vehicle?.catalogVehicleTypeId ?? null,
  }
}

function toRow(i: OrderItem): Row { return { ...i } }

/** Composer'ın yazabildiği kaynaklar (dış alım kendi akışından gelir). */
type DraftSource = "catalog" | "manual" | "bakimx" | "getirbakim"

// Composer'ın boş taslağı (tek satırlık ekleme formu için — listede birikmez).
// source: kalemin kaynağı (katalog composer → "catalog", manuel → "manual",
// BakımX kataloğu → "bakimx", GetirBakım → "getirbakim").
// includeVat AÇIKÇA yazılır (BAK-75): iyimser satır sunucu yanıtı gelmeden de
// listede doğru okunsun, "az önce KDV'siz eklenen kalem bir an KDV'li göründü"
// titremesi olmasın.
function emptyDraft(type: ItemType, source: DraftSource, includeVat: boolean): Row {
  return {
    id: "composer", type, name: "", sku: null, unit: "adet",
    quantity: 1, unitPrice: null, totalPrice: null, note: null, brand: null, category: null, categoryId: null,
    includeVat,
    source,
  }
}

/** Kalem satırı — kalıcılık katmanından bağımsız (bkz. PartsLaborEditor). */
export type PartsLaborRow = Row

/**
 * Ekleme modalının türü: parça ya da işçilik. Parça ekleme TEK formdur
 * (`PartAddForm`): Stoktan / Dışarıdan alındı kaynağı formun içinden seçilir (#1148).
 */
export type PartsAddType = "parca" | "iscilik"

/**
 * Ofiste dış alım (dışarıdan satın alınan parça) ekleme bağlamı (#1070). Çağıran
 * yalnız `procurement` planda açık VE kullanıcının `parts.purchase` yetkisi
 * varken verir — `addPurchaseItemAction` aynı iki kapıyı sunucuda uygular, yani
 * görünen seçenek hiçbir zaman yetki hatasına götürmez.
 */
export type PurchaseAddContext = PartPurchaseContext

/**
 * Kalem düzenleyicinin SUNUM çekirdeği: composer'lar (katalog araması, TecDoc
 * picker'ı, manuel parça diyalogu, işçilik autocomplete'i), masaüstü tablosu,
 * mobil kart listesi ve parça detay modalı.
 *
 * Kalıcılık BİLMEZ. Satırları prop olarak alır, değişiklikleri `onAdd`/`onCell`/
 * `onRemove` ile çağırana bildirir. İki adaptörü vardır:
 * - `PartsLaborGrid` (iş emri): yeni kalemi POST ile ekler, mevcut kalemin modal
 *   taslağını Kaydet'te tek PATCH ile yazar. `partId` set edilirse stok düşülür.
 * - `QuoteItemsEditor` (teklif): değişiklikleri react-hook-form `useFieldArray`
 *   durumunda tutar; kayıt yalnız teklif gönderilirken olur ve stok HİÇ hareket
 *   etmez (bkz. src/lib/quotes/quote-stock-invariant.test.ts).
 */
export function PartsLaborEditor({
  rows, vehicle, locked, loading, laborCatalog, orderId,
  allowExternalLabor = true, showAttributes = true,
  taxRateBps, onApplyStandardTax, vatPerLine = true, defaultVatLiable = false,
  flash, removingIds, onAdd, onCell, onRemove,
  onSaveRow,
  addingType: addingTypeProp, onAddingTypeChange, onAddDialogCloseAutoFocus,
  addSurface = "dialog", hideAddToolbar = false, editRequest,
  compactRows = false, purchase = null, addError = null,
}: {
  rows: Row[]
  vehicle?: PickerVehicle
  locked: boolean
  loading: boolean
  laborCatalog: LaborCatalogRow[]
  /** Yalnız iş emri tarafında dolu — dış alım (source=purchase) detay modalı için. */
  orderId?: string
  /** Dış işçilik yalnız iş emri kavramı; teklif kalemi tipi part|labor ile sınırlı. */
  allowExternalLabor?: boolean
  /** Marka/Kategori meta alanları — yalnız bunları saklayabilen tarafta gösterilir. */
  showAttributes?: boolean
  /** Belgenin (iş emri / teklif) KDV oranı — bps. Tanımsız/0 ise standart %20 varsayılır. */
  taxRateBps?: number | null
  /** Belgede KDV oranı yokken bir satırın KDV tick'i açılınca %20'yi belgeye yazar. */
  onApplyStandardTax?: () => void
  /**
   * Satır başına KDV tick'i gösterilsin mi. Teklifte `false`: QuoteItem'da
   * `includeVat` kolonu YOK, tick kaydedilemez — teklif KDV'si belgenin kendi
   * "KDV Oranı (%)" alanından gelir. Kaydedilemeyen bir kontrol göstermek
   * kullanıcıya yalan söylerdi.
   */
  vatPerLine?: boolean
  /** Yeni satırın KDV varsayılanı — iş emrinde kapalı (BAK-75), teklifte açık. */
  defaultVatLiable?: boolean
  flash: { rowId: string; kind: FlashKind } | null
  /** Silinmekte olan satırlar: listeden düşmeden önce kayarak sönerler (#1104). */
  removingIds?: ReadonlySet<string>
  onAdd: (draft: Row, options?: PartAddLineOptions) => Promise<boolean>
  onCell: OnCell
  onRemove: (row: Row) => void
  /** İş emri satırları bir taslak modalında düzenlenir; teklif editörü inline kalır. */
  onSaveRow?: (draft: Row, original: Row) => Promise<boolean>
  /**
   * Ekleme modalını dışarıdan yönetmek için (iş emri hızlı butonları, #881).
   * Verilmezse modal kendi durumunu tutar.
   */
  addingType?: PartsAddType | null
  onAddingTypeChange?: (type: PartsAddType | null) => void
  /** Dışarıdan açılan ekleme modalı kapanınca odağı açan öğeye döndürür (#913). */
  onAddDialogCloseAutoFocus?: (event: Event) => void
  /**
   * Ekleme yüzeyi: `"dialog"` (varsayılan); ofis ve teknisyen telefonda
   * `"sheet"` (alttan sayfa), lg'de diyalog (#1061, #1079). İki yüzey AYNI composer'ları çizer.
   */
  addSurface?: "dialog" | "sheet"
  /** Yerleşik "Parça ekle / İşçilik ekle" düğme şeridini çizme (kutucuklar tetikler). */
  hideAddToolbar?: boolean
  /**
   * Dışarıdan "şu satırı düzenle" isteği. Her istek yeni bir nesnedir; aynı
   * satıra ikinci dokunuş da yeniden açar.
   */
  editRequest?: { rowId: string } | null
  /**
   * Dar kapsayıcıda kart yerine iki satırlık kompakt satır (#968): ad + tutar /
   * "adet × birim fiyat", tüm aksiyonlar tek ⋯ menüsünde. Yalnız iş emri sayfası
   * verir; teklif ve teknisyen ekranı kartı korur.
   */
  compactRows?: boolean
  /** Doluysa Parça ekle diyaloğunda "Dış Alım" kipi çıkar (#1070); bkz. `PurchaseAddContext`. */
  purchase?: PurchaseAddContext | null
  /** Son kalem eklemenin sunucu hatası (ör. yetersiz stok) — Parça ekle formunda gösterilir. */
  addError?: string | null
}) {
  // Parça detay modalı (tek örnek) — arama, katalog picker'ı ve kalem satırları besler.
  const [detail, setDetail] = useState<DetailRequest | null>(null)
  const [ownAddingType, setOwnAddingType] = useState<PartsAddType | null>(null)
  const addingType = addingTypeProp !== undefined ? addingTypeProp : ownAddingType
  const setAddingType = onAddingTypeChange ?? setOwnAddingType
  const [editingRow, setEditingRow] = useState<Row | null>(null)
  // Dışarıdan gelen düzenleme isteği render sırasında işlenir (effect'te setState yok).
  const [handledEditRequest, setHandledEditRequest] = useState<typeof editRequest>(null)
  if (editRequest && editRequest !== handledEditRequest) {
    setHandledEditRequest(editRequest)
    const requested = rows.find((row) => row.id === editRequest.rowId)
    if (requested && onSaveRow && !locked) setEditingRow(requested)
  }
  const editDialogRef = useRef<HTMLDivElement>(null)
  // Radix ilk odağı DOM sırasındaki ilk tabbable'a (kaynak rozeti → tooltip açılır, ilk
  // Escape yalnız onu kapatırdı) verir. Klavyeli cihazda odak ilk DÜZENLENEBİLİR alana gider;
  // dokunmatikte alana odaklanmak ekran klavyesini açıp Kaydet'i örter, o yüzden odak diyalog
  // kutusunun kendisine verilir (tabIndex=-1; tek Escape yine kapatır).
  const focusFirstEditableField = useCallback((event: Event) => {
    const dialogNode = editDialogRef.current
    if (window.matchMedia("(pointer: coarse)").matches) {
      event.preventDefault()
      dialogNode?.focus({ preventScroll: true })
      return
    }
    const field = dialogNode?.querySelector<HTMLElement>(
      'input:not([disabled]):not([readonly]):not([type="hidden"]), textarea:not([disabled]):not([readonly]), [role="combobox"]:not([disabled]):not([aria-disabled="true"])',
    )
    if (!field) return
    event.preventDefault()
    field.focus({ preventScroll: true })
  }, [])
  const [savingRow, setSavingRow] = useState(false)
  const originalRow = editingRow ? rows.find((row) => row.id === editingRow.id) : undefined
  const editCell: OnCell = (_row, patch) => {
    setEditingRow((current) => current ? { ...current, ...patch } : null)
  }

  async function saveEditedRow() {
    if (!editingRow || !originalRow || !onSaveRow) return
    setSavingRow(true)
    try {
      if (await onSaveRow(editingRow, originalRow)) setEditingRow(null)
    } finally {
      setSavingRow(false)
    }
  }

  const documentTaxSet = (taxRateBps ?? 0) > 0
  const vat = useMemo<VatState>(
    () => ({
      taxBps: rowTaxBps(taxRateBps, false),
      pendingTaxBps: rowTaxBps(taxRateBps, vatPerLine && !!onApplyStandardTax),
      perLine: vatPerLine,
      defaultLiable: defaultVatLiable,
      ensureDocumentTax: () => {
        if (!documentTaxSet) onApplyStandardTax?.()
      },
    }),
    [taxRateBps, vatPerLine, defaultVatLiable, documentTaxSet, onApplyStandardTax]
  )

  const addDialogOpen = addingType === "iscilik"
  const addTitle = "İşçilik ekle"
  const addDescription = "Yeni kalem araç kabulüne Ekle seçilince kaydedilir."
  const addComposer = (
    <LaborComposer onAdd={async (draft) => {
      const added = await onAdd(draft)
      if (added) setAddingType(null)
      return added
    }} disabled={loading} catalog={laborCatalog} allowExternal={allowExternalLabor} modalLayout />
  )

  // Parça ekle formu: Ekle ile gelen kalem taslağını iş emri/teklif taslağına bindirir.
  const addPartLine = (line: PartLineDraft, options?: PartAddLineOptions) =>
    onAdd({ ...emptyDraft("part", line.source, vat.defaultLiable), ...line }, options)

  const headCls = "text-xs font-medium uppercase tracking-wide text-muted-foreground"
  const optionsTypeId = useTecdocTypeId(vehicle?.catalogVehicleTypeId)

  return (
    <VatContext.Provider value={vat}>
    <PartAttrOptionsProvider vehicleTypeId={optionsTypeId}>
    <TooltipProvider>
    {/* min-w-0: düzenleyici bir grid/flex hücresinin içine konduğunda (teklif
        ekranında FormItem `display:grid`) hücrenin otomatik asgari genişliği
        min-content olur; içerideki 52rem'lik tablo yüzünden hücre 834px'e
        büyüyüp Card'ın `overflow-hidden`'ı tarafından KESİLİYORDU (#290).
        @container: masaüstü tablo / mobil kart seçimi artık ekran genişliğine
        değil DÜZENLEYİCİNİN KENDİ genişliğine bakıyor — dar bir kolonda
        (teklif formu ~730px) yatay kaydırmalı tablo yerine kart düzeni çıkar. */}
    <div className="@container min-w-0 space-y-4" data-pl="root">
      {/* İş emrinde ekleme modalı, teklif editöründe mevcut inline composer. */}
      {!locked && onSaveRow && !hideAddToolbar && (
        <div className="flex flex-wrap gap-2" data-pl="toolbar">
          <Button variant="outline" onClick={() => setAddingType("parca")}><PackagePlus className="size-4" /> Parça ekle</Button>
          <Button variant="outline" onClick={() => setAddingType("iscilik")}><Wrench className="size-4" /> İşçilik ekle</Button>
        </div>
      )}
      {!locked && !onSaveRow && (
        <Tabs defaultValue="parca">
          <TabsList variant="line" size="control" className="w-full flex-nowrap gap-1 border-b border-border -mb-px sm:gap-2">
            <TabsTrigger value="parca" className="shrink-0">
              <PackagePlus className="size-4" /> Parça
            </TabsTrigger>
            <TabsTrigger value="iscilik" className="shrink-0">
              <Wrench className="size-4" /> İşçilik
            </TabsTrigger>
          </TabsList>

          <TabsContent value="parca" className="pt-4">
            <ComposerCard>
              <UnifiedPartComposer vehicle={vehicle} onAdd={onAdd} disabled={loading} onShowDetail={setDetail} />
            </ComposerCard>
          </TabsContent>
          <TabsContent value="iscilik" className="pt-4">
            <ComposerCard>
              <LaborComposer
                onAdd={onAdd}
                disabled={loading}
                catalog={laborCatalog}
                allowExternal={allowExternalLabor}
              />
            </ComposerCard>
          </TabsContent>
        </Tabs>
      )}

      {addSurface === "sheet" ? (
        <BottomSheet
          open={addDialogOpen}
          onOpenChange={(open) => { if (!open) setAddingType(null) }}
          title={addTitle}
          description={addDescription}
          onCloseAutoFocus={onAddDialogCloseAutoFocus}
          // Arama kutusu klavye açar; sonuç listesi klavyenin üstünde kalsın (#1092).
          size="full"
        >
          {addComposer}
        </BottomSheet>
      ) : (
      <Dialog open={addDialogOpen} onOpenChange={(open) => { if (!open) setAddingType(null) }}>
        <DialogContent
          className="sm:max-w-2xl"
          onCloseAutoFocus={onAddDialogCloseAutoFocus}
        >
          <DialogHeader>
            <DialogTitle>{addTitle}</DialogTitle>
            <DialogDescription>{addDescription}</DialogDescription>
          </DialogHeader>
          {addComposer}
        </DialogContent>
      </Dialog>
      )}

      {/* Parça ekle (#1148): tek form — Stoktan / Dışarıdan alındı formun içinden
          seçilir. Kapanınca söküldüğü için her açılış temiz başlar. */}
      {addingType === "parca" && !locked && (
        <PartAddForm
          surface={addSurface}
          onClose={() => setAddingType(null)}
          onCloseAutoFocus={onAddDialogCloseAutoFocus}
          orderId={orderId ?? null}
          vehicle={vehicle}
          onAddStockLine={addPartLine}
          addError={addError}
          purchase={purchase ?? null}
        />
      )}

      {!locked && <Separator />}

      {/* BAK-91 — maliyetine duran kalemler için liste üstü hatırlatma. Kilitli
          belgede gizli: fiyat artık değiştirilemez, uyarı yalnız gürültü olur. */}
      {!locked && <PurchaseMarginNotice rows={rows} />}

      {/* Ortak çarşaf liste: her iki tab'dan eklenen kalemler. Düzenle + sil. */}
      {/* Geniş kapsayıcı (≥54rem): gerçek shadcn Base <table>. Eşik tablonun kendi
          min genişliği; altında tablo zaten yatay kaydırmaya düşerdi, onun yerine
          aşağıdaki kart düzeni devreye girer.
          Satır alanı kendi içinde kayar; listenin sonunda `overscroll` sayfaya
          devredildiği için kullanıcı aynı hareketle ana sayfayı sürdürür. */}
      <div className="hidden overflow-hidden rounded-md border border-border @min-[54rem]:block" data-pl="table">
        <Table className="min-w-[54rem] table-fixed" containerClassName={ITEM_LIST_SCROLL}>
          <colgroup>
            <col className="w-40" />{/* Tür */}
            <col />{/* Parça / İşçilik + Marka/Kategori meta (kalan alan) */}
            <col className="w-28" />{/* Miktar */}
            <col className="w-24" />{/* Birim */}
            {vatPerLine && <col className="w-16" />}{/* KDV */}
            <col className="w-36" />{/* Birim Fiyat */}
            <col className="w-28" />{/* Toplam */}
            {/* İşlem — ⋯ + düzenle + sil: üç 32px ikon + boşluk (~100px) ve hücre
                dolgusu (16px) = 116px; w-30 = 120px (#967, eskiden w-24 Toplam'ı kırpıyordu) */}
            <col className="w-30" />
          </colgroup>
          <TableHeader className="sticky top-0 z-10 bg-muted">
            <TableRow className="hover:bg-transparent">
              <TableHead className={cn(headCls, "pl-[18px]")}>Tür</TableHead>
              <TableHead className={headCls}>Parça / İşçilik</TableHead>
              <TableHead className={cn(headCls, "text-center")}>Miktar</TableHead>
              <TableHead className={cn(headCls, "text-center")}>Birim</TableHead>
              {/* BAK-53 — satır KDV'ye tabi mi. Tick açıkken satırın altında
                  eklenecek KDV tutarı yazar; Genel Toplam'a da o KDV girer. */}
              {vatPerLine && <TableHead className={cn(headCls, "text-center")}>KDV</TableHead>}
              <TableHead className={cn(headCls, "text-right")}>Birim Fiyat</TableHead>
              <TableHead className={cn(headCls, "text-right")}>Toplam</TableHead>
              <TableHead className={cn(headCls, "text-right")}><span className="sr-only">İşlem</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <TableRow className="hover:bg-transparent">
                <TableCell colSpan={vatPerLine ? 8 : 7}>
                  <EmptyItemsHint locked={locked} />
                </TableCell>
              </TableRow>
            ) : (
              rows.map((row) => (
                <DesktopPartRow
                  key={row.id}
                  row={row}
                  orderId={orderId}
                  locked={locked}
                  readOnlyFields={!!onSaveRow}
                  onEdit={onSaveRow && !locked ? setEditingRow : undefined}
                  vehicle={vehicle}
                  showAttributes={showAttributes}
                  onCell={onCell}
                  onRemove={onRemove}
                  flash={flash?.rowId === row.id ? flash.kind : null}
                  removing={removingIds?.has(row.id)}
                  onShowDetail={setDetail}
                />
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {/* Dar kapsayıcı (<54rem): kart düzeni — mobil ekran VE masaüstündeki dar
          kolon (teklif formu) aynı düzeni paylaşır. İç scroll sonu sayfaya
          zincirlenir; kullanıcı parmağını/işaretçiyi taşımak zorunda kalmaz. */}
      <div className={cn("space-y-2 @min-[54rem]:hidden", rows.length > 0 && ITEM_LIST_SCROLL)} data-pl="cards">
        {rows.length === 0 ? (
          <EmptyItemsHint locked={locked} />
        ) : (
          rows.map((row) => {
            const rowProps = {
              row,
              orderId,
              locked,
              readOnlyFields: !!onSaveRow,
              onEdit: onSaveRow && !locked ? setEditingRow : undefined,
              vehicle,
              onCell,
              onRemove,
              flash: flash?.rowId === row.id ? flash.kind : null,
              removing: removingIds?.has(row.id),
              onShowDetail: setDetail,
            }
            return compactRows
              ? <CompactPartRow key={row.id} {...rowProps} />
              : <MobilePartRow key={row.id} {...rowProps} showAttributes={showAttributes} />
          })
        )}
      </div>

      {/* Parça detayı — TEK örnek; arama dropdown'ı, katalog picker'ı ve kalem
          satırları buraya `setDetail` ile istek gönderir. */}
      <PartDetailDialog
        target={detail?.target ?? null}
        onOpenChange={(open) => { if (!open) setDetail(null) }}
        onSelect={detail?.onSelect}
      />
      <Dialog open={editingRow != null} onOpenChange={(open) => { if (!open && !savingRow) setEditingRow(null) }}>
        <DialogContent
          ref={editDialogRef}
          className="sm:max-w-xl"
          onOpenAutoFocus={focusFirstEditableField}
        >
          <DialogHeader>
            <DialogTitle>Kalemi düzenle</DialogTitle>
            <DialogDescription>Değişiklikler Kaydet seçilince araç kabulüne uygulanır.</DialogDescription>
          </DialogHeader>
          {editingRow && (
            <VatContext.Provider
              value={{
                ...vat,
                // Kaydet, özgün satır tabi değilken tick'i belgeye %20 yazar —
                // önizleme de aynısını göstersin (saveEditedRow koşuluyla aynı).
                taxBps: originalRow?.includeVat === false ? vat.pendingTaxBps : vat.taxBps,
                ensureDocumentTax: () => {},
              }}
            >
              {/* Düz e-santral form yüzeyi (#1339): liste kartı (MobilePartRow)
                  burada kart-içinde-kart ve aksan şeridi çiziyordu. */}
              <EditItemFields
                key={editingRow.id}
                row={editingRow}
                vehicle={vehicle}
                showAttributes={showAttributes}
                onCell={editCell}
                onShowDetail={setDetail}
                hasOrder={orderId != null}
                canProcure={purchase != null && orderId != null}
              />
            </VatContext.Provider>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditingRow(null)} disabled={savingRow}>İptal</Button>
            <Button variant="foreground" onClick={saveEditedRow} disabled={savingRow || !editingRow?.name.trim()}>
              {savingRow ? <><Loader2 className="size-4 animate-spin" />Kaydediliyor</> : "Kaydet"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
    </TooltipProvider>
    </PartAttrOptionsProvider>
    </VatContext.Provider>
  )
}

/**
 * Kalem listesi, iş emri özetini görünür tutacak kadar sınırlıdır; kritik fark
 * `overscroll-contain` OLMAMASIDIR. Liste sona gelince wheel/touch hareketi
 * ana sayfanın kaydırmasına zincirlenir.
 */
const ITEM_LIST_SCROLL = "max-h-[26rem] overflow-y-auto"

/**
 * Liste üstü marj hatırlatması (BAK-91).
 *
 * Satır-içi renk tek kalemi işaretler; bu şerit iş emrini KAPATAN kişiye toplu
 * cevap verir ("2 kalem hâlâ alış fiyatında"). Şerit kalemlerin ÜSTÜNDE kalır;
 * uzun listede kullanıcı iç listeyi kaydırır, sonunda hareket sayfaya devreder.
 *
 * Engelleyici DEĞİLDİR: sıfır marjla satmak geçerli bir karar olabilir (garanti,
 * jest). Eksik olan kural değil görünürlüktü.
 */
function PurchaseMarginNotice({ rows }: { rows: Row[] }) {
  const message = purchaseMarginNoticeMessage(rows)
  if (!message) return null
  return (
    <Alert variant="warning" role="status">
      <AlertTriangle />
      <AlertTitle className="text-xs font-medium text-pretty">{message}</AlertTitle>
    </Alert>
  )
}

/**
 * İŞ EMRİ adaptörü: yeni kalemi ekler ve modalda düzenlenen satırı tek PATCH ile
 * kaydeder. `__partId` doluysa eklemede sunucu stoktan düşer/rezerve eder.
 * Teklif tarafı bu adaptörü KULLANMAZ (bkz. QuoteItemsEditor).
 */
export function PartsLaborGrid({
  orderId, status, items, vehicle, onError, loading, laborCatalog, taxRateBps, onApplyStandardTax,
  allowExternalLabor = true, addingType, onAddingTypeChange, onAddDialogCloseAutoFocus,
  addSurface, hideAddToolbar, editRequest,
  compactRows, purchase,
}: {
  orderId: string
  status: string
  items: OrderItem[]
  vehicle?: PickerVehicle
  onError: (msg: string) => void
  onLoading: (b: boolean) => void
  loading: boolean
  laborCatalog: LaborCatalogRow[]
  /** İş emrinin KDV oranı (bps) — KDV dahil/hariç gösterimi için. */
  taxRateBps?: number | null
  /** İş emrinde KDV oranı yokken standart %20'yi uygulayan geri çağırım. */
  onApplyStandardTax?: () => void
  /**
   * İşçilik composer'ında İç/Dış mod geçişi. Teknisyen ekranında KAPALI: dış
   * işçilik orada "Dış Alımlar" sekmesine taşındı; ofis ekranı varsayılanla
   * (true) değişmeden devam eder.
   */
  allowExternalLabor?: boolean
  /** Ekleme modalı dışarıdan yönetilir (bkz. `PartsLaborEditor`). */
  addingType?: PartsAddType | null
  onAddingTypeChange?: (type: PartsAddType | null) => void
  onAddDialogCloseAutoFocus?: (event: Event) => void
  /** Ekleme yüzeyi ve dış düzenleme isteği; bkz. `PartsLaborEditor`. */
  addSurface?: "dialog" | "sheet"
  hideAddToolbar?: boolean
  editRequest?: { rowId: string } | null
  /** Dar kapsayıcıda iki satırlık kompakt kalem satırı (#968); bkz. `PartsLaborEditor`. */
  compactRows?: boolean
  /** Ofiste dış alım ekleme bağlamı (#1070); bkz. `PurchaseAddContext`. */
  purchase?: PurchaseAddContext | null
}) {
  const router = useRouter()
  const locked = isOrderLocked(status as OrderStatus)
  const [rows, setRows] = useState<Row[]>(items.map(toRow))
  // Son ekleme hatası: Parça ekle formu sayfanın üst uyarısının ÖNÜNDE açık durur.
  const [addError, setAddError] = useState<string | null>(null)
  // Form her açılıp kapanışta temiz başlar: önceki eklemenin hatası yeni formda kalmaz.
  const [prevAddingType, setPrevAddingType] = useState(addingType)
  if (prevAddingType !== addingType) {
    setPrevAddingType(addingType)
    setAddError(null)
  }
  // #1149: GetirBakım siparişi için eklenen kalemin "Tedarikçi fiyatları" penceresi.
  const [supplierFollowUp, setSupplierFollowUp] = useState<
    { id: string; name: string; sku: string | null; brand: string | null; quantity: number } | null
  >(null)
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  // Sessiz otosave'i / yeni eklemeyi görünür kılan geçici satır işareti:
  // başarılı PATCH sonrası "✓ Kaydedildi", yeni kalem eklendikten sonra
  // "✓ Eklendi" olarak 2 sn gösterilir (tecrübesiz kullanıcı için
  // "değişikliğim kaydoldu mu / parça eklendi mi?" belirsizliğini kaldırır).
  const [flash, setFlash] = useState<{ rowId: string; kind: FlashKind } | null>(null)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  function flashRow(rowId: string, kind: FlashKind) {
    setFlash({ rowId, kind })
    if (flashTimer.current) clearTimeout(flashTimer.current)
    flashTimer.current = setTimeout(() => setFlash(null), 2000)
  }

  // Sunucu items'ı yerele senkronla. Runtime-only brandSupplierId (persist
  // EDİLMEZ) önceki satırdan id ile taşınır ki marka→kategori filtresi
  // router.refresh() sonrası da (tam yeniden yüklemeye kadar) yaşasın.
  // Silmesi sürmekte olan satırlar (#1104): yanıttan önce gelen bir yenileme
  // iyimser olarak düşen satırı listeye geri koymasın.
  const pendingDeletes = useRef<Set<string>>(new Set())
  const [removingIds, setRemovingIds] = useState<ReadonlySet<string>>(() => new Set())
  const removeTimers = useRef<Set<ReturnType<typeof setTimeout>>>(new Set())

  useEffect(() => {
    // Ref, güncelleyicinin (render sırasında koşar) dışında okunur.
    const synced = withoutPending(items, pendingDeletes.current)
    setRows((prev) => {
      const prevById = new Map(prev.map((r) => [r.id, r]))
      return synced.map((i) => {
        const prevRow = prevById.get(i.id)
        return prevRow ? { ...toRow(i), brandSupplierId: prevRow.brandSupplierId } : toRow(i)
      })
    })
  }, [items])

  useEffect(() => {
    const timers = saveTimers.current
    const removals = removeTimers.current
    return () => {
      Object.values(timers).forEach((t) => clearTimeout(t))
      if (flashTimer.current) clearTimeout(flashTimer.current)
      removals.forEach((t) => clearTimeout(t))
      removals.clear()
    }
  }, [])

  function patchLocal(rowId: string, patch: Partial<Row>) {
    setRows((prev) => prev.map((r) => (r.id === rowId ? { ...r, ...patch } : r)))
  }

  // Composer'dan gelen taslağı TEK POST ile ekle. Başarıda optimistik olarak
  // listeye ekler + router.refresh() ile sunucudan doğrular. true dönerse
  // composer kendini sıfırlar.
  async function addItem(draft: Row, options?: PartAddLineOptions): Promise<boolean> {
    const name = draft.name.trim()
    if (!name) return false
    setAddError(null)
    const fd = new FormData()
    fd.set("serviceOrderId", orderId)
    fd.set("type", draft.type)
    fd.set("name", name)
    if (draft.sku) fd.set("sku", draft.sku)
    if (draft.unit) fd.set("unit", draft.unit)
    fd.set("quantity", String(draft.quantity))
    if (draft.unitPrice != null) fd.set("unitPrice", String(draft.unitPrice))
    if (draft.brand) fd.set("brand", draft.brand)
    if (draft.category) fd.set("category", draft.category)
    if (draft.categoryId != null) fd.set("categoryId", String(draft.categoryId))
    // Katalog bağlantısı: satırda "Parça detayı" (ⓘ) ancak bu id ile açılabilir.
    if (draft.tecdocArticleId != null) fd.set("tecdocArticleId", String(draft.tecdocArticleId))
    if (draft.source) fd.set("source", draft.source)
    // BakımX katalog bağı. Sunucu ürünü bu id ile DB'den okur ve kalemin
    // ad/parça no/marka/kategori/alış fiyatı alanlarını oradan yazar — buradan
    // gönderilen değerler yalnız iyimser satır içindir (bkz. addOrderItemAction).
    if (draft.bakimxProductId) fd.set("bakimxProductId", draft.bakimxProductId)
    if (draft.getirbakimProductId) fd.set("getirbakimProductId", draft.getirbakimProductId)
    // Dış işçiliğin alış fiyatı (#749) — sunucu yalnız bu tipte kabul eder.
    if (draft.type === "external_labor" && draft.purchasePriceKurus != null) {
      fd.set("purchasePriceKurus", String(draft.purchasePriceKurus))
    }
    // BAK-53 — satır KDV bayrağı. Sunucu varsayılanı da `true`, ama taslakta
    // kullanıcı işareti kaldırdıysa o karar kaybolmamalı.
    if (draft.includeVat !== undefined) fd.set("includeVat", String(draft.includeVat !== false))
    // Stok kartına bağlıysa sunucu stoğu düşürür (bkz. Row.__partId).
    if (draft.__partId) fd.set("partId", draft.__partId)
    try {
      const res = await branchFetch("/api/orders/items", { method: "POST", body: fd })
      const data = await res.json()
      if (data.success && data.id) {
        const realId: string = data.id
        setRows((prev) => [
          ...prev,
          { ...toRow(draft), id: realId, __draft: false, brandSupplierId: draft.brandSupplierId },
        ])
        // Arama kutusu ekleme sonrası temizlendiği için ekranda "bir şey oldu mu?"
        // sorusu kalıyordu (issue #209): eklenen kalemin adını toast ile bildir ve
        // listeye düşen satırı kısa süre "✓ Eklendi" ile işaretle.
        toast.success(formatItemAddedMessage(draft.type, name))
        flashRow(realId, "added")
        // #1149 — "GetirBakım'dan sipariş et": yeni kalemin "Tedarikçi fiyatları"
        // penceresi açılır; sipariş orada kullanıcı onayıyla verilir (otomatik
        // teklif/satın alma yok). Yetkisiz kullanıcı seçeneği "ürünü olarak ekle" görür.
        if (options?.getirbakimChoice) {
          if (shouldOpenSupplierPricesAfterAdd({ choice: options.getirbakimChoice, hasOrder: true, canProcure: purchase != null })) {
            setSupplierFollowUp({ id: realId, name, sku: draft.sku, brand: draft.brand ?? null, quantity: draft.quantity })
          }
        }
        router.refresh()
        return true
      }
      // Satır-içi hata yalnız Parça ekle formuna aittir; işçilik hatası orada görünmez.
      if (draft.type === "part") setAddError(data.error || "Kalem eklenemedi")
      onError(data.error || "Kalem eklenemedi")
      return false
    } catch (err) {
      const message = branchFetchErrorMessage(err, "Bir hata oluştu")
      if (draft.type === "part") setAddError(message)
      onError(message)
      return false
    }
  }

  // Kalıcı satır hücre patch'i (debounce'lu, alan-bazlı anahtar).
  function persistUpdate(rowId: string, patch: Partial<OrderItem>, opts?: { debounce?: boolean }) {
    // Boş ad'ı sunucuya GÖNDERME: sunucu min(1) ile reddedip satırı eski adına
    // revert ediyordu. Ad yalnız yerelde boşaltılır; dolu ad yazılınca PATCH gider.
    if (patch.name !== undefined && !patch.name.trim()) return
    const send = async () => {
      const fd = new FormData()
      if (patch.quantity !== undefined) fd.set("quantity", String(patch.quantity))
      if (patch.unitPrice !== undefined) fd.set("unitPrice", String(patch.unitPrice))
      if (patch.brand !== undefined) fd.set("brand", patch.brand ?? "")
      if (patch.category !== undefined) fd.set("category", patch.category ?? "")
      if (patch.categoryId !== undefined) fd.set("categoryId", patch.categoryId != null ? String(patch.categoryId) : "")
      if (patch.sku !== undefined) fd.set("sku", patch.sku ?? "")
      if (patch.tecdocArticleId !== undefined)
        fd.set("tecdocArticleId", patch.tecdocArticleId != null ? String(patch.tecdocArticleId) : "")
      if (patch.name !== undefined) fd.set("name", patch.name)
      if (patch.unit !== undefined) fd.set("unit", patch.unit ?? "")
      if (patch.includeVat !== undefined) fd.set("includeVat", String(patch.includeVat !== false))
      try {
        const res = await branchFetch(`/api/orders/items?id=${rowId}&orderId=${orderId}`, { method: "PATCH", body: fd })
        const data = await res.json()
        if (!data.success) { onError(data.error || "Kalem güncellenemedi"); setRows(items.map(toRow)) }
        else { flashRow(rowId, "saved"); router.refresh() }
      } catch (err) { onError(branchFetchErrorMessage(err, "Bir hata oluştu")); setRows(items.map(toRow)) }
    }
    if (opts?.debounce) {
      const key = `${rowId}:${Object.keys(patch).sort().join(",")}`
      clearTimeout(saveTimers.current[key])
      saveTimers.current[key] = setTimeout(send, 500)
    } else { void send() }
  }

  // Listedeki kalıcı satırın hücre değişimi: yereli güncelle + PATCH.
  // opts.localOnly: yalnız yerel (katalog arama kutusuna YAZARKEN; kalıcılık seçimde).
  const onCell: OnCell = (row, patch, opts) => {
    patchLocal(row.id, patch)
    if (opts?.localOnly) return
    persistUpdate(row.id, patch, opts)
  }

  async function saveRow(draft: Row, original: Row): Promise<boolean> {
    const baseFields = ["name", "sku", "unit", "quantity", "unitPrice", "brand", "category", "categoryId", "tecdocArticleId", "includeVat"] as const
    // Alış fiyatı bu yoldan yalnız dış işçilikte düzenlenir (#749); dış alım
    // parçasının alışı kendi detay modalından gider.
    const fields = draft.type === "external_labor"
      ? [...baseFields, "purchasePriceKurus" as const]
      : baseFields
    const changed = fields.filter((field) => (draft[field] ?? null) !== (original[field] ?? null))
    const replaced = draft.__replaced === true
    if (changed.length === 0 && !replaced) return true
    const fd = new FormData()
    for (const field of changed) fd.set(field, String(draft[field] ?? ""))
    if (changed.includes("category") && !changed.includes("categoryId")) fd.set("categoryId", "")
    // #1339 — parça arama önerisiyle değiştirildiyse kimlik TEK pakette gider:
    // kaynak + tüm bağlar ("" = bağ yok) + metin. Sunucu eski stok kartını iade
    // edip yenisini aynı transaction'da ayırır; yetersiz stokta tümü reddedilir.
    if (replaced) {
      for (const field of ["name", "sku", "unit", "brand", "category", "categoryId", "tecdocArticleId"] as const) {
        fd.set(field, String(draft[field] ?? ""))
      }
      // Satış fiyatı da HER ZAMAN gider (özgünle aynı olsa bile): gönderilmezse
      // sunucu BakımX/GetirBakım ürününün ön-fiyatını (alış maliyeti) yazar ve
      // kullanıcının geri yazdığı satış fiyatı sessizce maliyete iner.
      if (draft.unitPrice != null) fd.set("unitPrice", String(draft.unitPrice))
      fd.set("source", draft.source ?? "manual")
      fd.set("partId", draft.__partId ?? "")
      fd.set("bakimxProductId", draft.bakimxProductId ?? "")
      fd.set("getirbakimProductId", draft.getirbakimProductId ?? "")
    }
    try {
      const res = await branchFetch(`/api/orders/items?id=${draft.id}&orderId=${orderId}`, { method: "PATCH", body: fd })
      const data = await res.json()
      if (!data.success) {
        const message = data.error || "Kalem güncellenemedi"
        onError(message)
        toast.error(message)
        return false
      }
      if (draft.includeVat && original.includeVat === false && (taxRateBps ?? 0) <= 0) onApplyStandardTax?.()
      const saved: Row = replaced
        ? { ...draft, __replaced: undefined, __getirbakimChoice: undefined, hasStockLink: draft.__partId != null }
        : draft
      setRows((prev) => prev.map((row) => row.id === draft.id ? saved : row))
      flashRow(draft.id, "saved")
      // #1359 — düzenlemede "GetirBakım'dan sipariş et": eklemedeki kuralla aynı,
      // değişen kalemin "Tedarikçi fiyatları" penceresi açılır (sipariş orada onaylanır).
      const choice = replaced ? draft.__getirbakimChoice : undefined
      if (choice && shouldOpenSupplierPricesAfterAdd({ choice, hasOrder: true, canProcure: purchase != null })) {
        setSupplierFollowUp({ id: draft.id, name: draft.name, sku: draft.sku, brand: draft.brand ?? null, quantity: draft.quantity })
      }
      router.refresh()
      return true
    } catch (err) {
      const message = branchFetchErrorMessage(err, "Kalem güncellenemedi")
      onError(message)
      toast.error(message)
      return false
    }
  }

  // İyimser silme (#1104): satır hemen kayarak söner ve sunucu yanıtı
  // beklenmeden listeden düşer; istek animasyonla paralel gider. Sunucu
  // reddederse satır eski yerine döner ve hata gösterilir. (Önceden yanıt
  // okunmuyordu: 400 dönen silme de satırı ekrandan siliyordu.)
  async function removeRow(row: Row) {
    if (pendingDeletes.current.has(row.id)) return
    const index = rows.findIndex((r) => r.id === row.id)
    pendingDeletes.current.add(row.id)
    setRemovingIds((prev) => new Set(prev).add(row.id))
    const dropped = dropRowAfterAnimation(row.id)

    let error: string | null = null
    try {
      const res = await branchFetch(`/api/orders/items?id=${row.id}&orderId=${orderId}`, { method: "DELETE" })
      const data = await res.json().catch(() => null)
      if (!res.ok || !data?.success) error = data?.error || "Kalem silinemedi"
    } catch (err) {
      error = branchFetchErrorMessage(err, "Kalem silinemedi")
    }
    // Animasyon bitmeden dönen hata satırı ikinci kez oynatmasın diye geri
    // koyma, satır düştükten sonra yapılır.
    await dropped
    pendingDeletes.current.delete(row.id)
    if (error) {
      setRows((prev) => reinsertRow(prev, row, index))
      onError(error)
      return
    }
    router.refresh()
  }

  // Kayma animasyonu bitince satırı yerel listeden düşürür; silme isteği bunu
  // beklemez, paralel gider.
  function dropRowAfterAnimation(rowId: string): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        removeTimers.current.delete(timer)
        setRows((prev) => prev.filter((r) => r.id !== rowId))
        setRemovingIds((prev) => {
          const next = new Set(prev)
          next.delete(rowId)
          return next
        })
        resolve()
      }, rowRemoveDelayMs())
      removeTimers.current.add(timer)
    })
  }

  return (
    <>
      <PartsLaborEditor
        rows={rows}
        vehicle={vehicle}
        locked={locked}
        loading={loading}
        laborCatalog={laborCatalog}
        orderId={orderId}
        taxRateBps={taxRateBps}
        onApplyStandardTax={onApplyStandardTax}
        allowExternalLabor={allowExternalLabor}
        flash={flash}
        removingIds={removingIds}
      onAdd={addItem}
      onCell={onCell}
      onRemove={removeRow}
      onSaveRow={saveRow}
      addingType={addingType}
      onAddingTypeChange={onAddingTypeChange}
      onAddDialogCloseAutoFocus={onAddDialogCloseAutoFocus}
      addSurface={addSurface}
      hideAddToolbar={hideAddToolbar}
      editRequest={editRequest}
      compactRows={compactRows}
      purchase={purchase}
      addError={addError}
    />
    {supplierFollowUp && (
      <SupplierPriceDialog
        open
        onOpenChange={(open) => { if (!open) setSupplierFollowUp(null) }}
        part={{ name: supplierFollowUp.name, sku: supplierFollowUp.sku, brand: supplierFollowUp.brand }}
        orderId={orderId}
        orderItemId={supplierFollowUp.id}
        quantity={supplierFollowUp.quantity}
      />
    )}
    </>
  )
}

// ── Composer ekleme kartı: composer'ı listeden görsel olarak ayıran hafif marka tonu.
function ComposerCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-md border border-border bg-gradient-to-b from-primary/[0.06] to-transparent p-4">
      {children}
    </div>
  )
}

// ── Composer: küçük alan etiketi ─────────────────────────────────────────────
// flex + gap, space-y DEĞİL: Base UI Autocomplete kökü alanın sonuna gizli bir
// input öğesi ekliyor; space-y görünür girdiye 4px alt boşluk verip items-end
// satırda adı Miktar/Fiyat'tan 4px yukarı itiyordu (#888).
function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <span className="block text-xs font-medium text-muted-foreground">{label}</span>
      {children}
    </div>
  )
}

// Composer'ın belirgin birincil "Ekle" CTA'sı. Masaüstünde satır-içi (auto);
// mobilde tam genişlik → dokunma hedefi büyük, aksiyon net.
function AddButton({ draft, onSubmit, submitting, disabled }: {
  draft: Row; onSubmit: () => void; submitting: boolean; disabled: boolean
}) {
  return (
    <Button variant="foreground" type="button" size="default" onClick={onSubmit}
      disabled={disabled || submitting || !draft.name.trim()}
      className="w-full sm:w-auto">
      {submitting ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
      Ekle
    </Button>
  )
}

type ModeOption<T extends string> = { value: T; label: string; Icon: typeof Wrench }

const LABOR_MODE_OPTIONS: ModeOption<"labor" | "external_labor">[] = [
  { value: "labor", label: "İç İşçilik", Icon: Wrench },
  { value: "external_labor", label: "Dış İşçilik", Icon: ExternalLink },
]

// İki-düğmeli segment: İşçilik composer'ında İç / Dış işçilik.
function ModeToggle<T extends string>({ value: current, options, onChange, disabled }: {
  value: T; options: ModeOption<T>[]; onChange: (m: T) => void; disabled: boolean
}) {
  return (
    <div className="inline-flex rounded-md border border-input bg-muted/40 p-0.5">
      {options.map(({ value, label, Icon }) => (
        <Button
          key={value}
          type="button"
          size="sm"
          variant={current === value ? "secondary" : "ghost"}
          aria-pressed={current === value}
          disabled={disabled}
          onClick={() => onChange(value)}
          className={cn("gap-1.5", current !== value && "text-muted-foreground")}
        >
          <Icon className="size-3.5" /> {label}
        </Button>
      ))}
    </div>
  )
}

// İç işçilik ad alanı: serbest-metin Autocomplete + atölyenin kendi işçilik
// tanımlarından öneriler. Öneri seçilince ad + varsayılan ücret dolar; serbest
// metin de yazılabilir (katalogda olmayan işçilik — fiyat elle girilir).
function LaborAutocompleteField({ draft, onCell, disabled, catalog }: {
  draft: Row; onCell: OnCell; disabled: boolean; catalog: LaborCatalogRow[]
}) {
  const items = useMemo(() => searchLaborItems(catalog, draft.name), [catalog, draft.name])
  return (
    <Autocomplete
      items={items}
      value={draft.name}
      filter={null}
      autoHighlight
      openOnInputClick
      itemToStringValue={(e: LaborCatalogRow) => e.name}
      onValueChange={(v: string) => {
        // Ad tanımlı bir işçiliğe birebir eşleşiyorsa varsayılan ücreti taşı;
        // eşleşme bozulunca/temizlenince fiyatı da düşür ki katalog fiyatı
        // serbest kaleme sızmasın.
        const match = catalog.find((e) => e.name === v)
        onCell(draft, { name: v, unitPrice: match ? match.defaultPriceKurus : null })
      }}
    >
      <AutocompleteInput
        render={
          <Input
            placeholder="İşçilik ara veya kendi kalemini yaz"
            disabled={disabled}
            title={draft.name || undefined}
          />
        }
      />
      <AutocompleteContent>
        <AutocompleteEmpty>
          Eşleşen işçilik yok — kendi kaleminizi yazabilirsiniz
        </AutocompleteEmpty>
        <AutocompleteList>
          {(e: LaborCatalogRow) => (
            <AutocompleteItem
              key={e.id}
              value={e}
              onClick={() => onCell(draft, { name: e.name, unitPrice: e.defaultPriceKurus })}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{e.name}</span>
                <span className="block text-[11px] text-muted-foreground">
                  {[e.category, e.defaultPriceKurus != null ? formatTRY(e.defaultPriceKurus) : null]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </AutocompleteItem>
          )}
        </AutocompleteList>
      </AutocompleteContent>
    </Autocomplete>
  )
}

// ── İşçilik composer: İç (katalog öneri + serbest) / Dış (serbest) işçilik.
// mode+nonce anahtarıyla remount → mod değişince ve her eklemede yerel state
// (draft, arama kutusu) temiz sıfırlanır.
function LaborComposer({ onAdd, disabled, catalog, allowExternal = true, modalLayout = false }: {
  onAdd: (draft: Row) => Promise<boolean>; disabled: boolean; catalog: LaborCatalogRow[]
  /** Teklifte kapalı: QuoteItem tipi yalnız part|labor kabul eder. */
  allowExternal?: boolean
  modalLayout?: boolean
}) {
  const [nonce, setNonce] = useState(0)
  const [mode, setMode] = useState<"labor" | "external_labor">("labor")
  const effectiveMode = allowExternal ? mode : "labor"
  return (
    <div className="space-y-3">
      {allowExternal && <ModeToggle value={mode} options={LABOR_MODE_OPTIONS} onChange={setMode} disabled={disabled} />}
      {/* Kip değişince / eklemeden sonra yeni form kısa bir belirmeyle gelir (#1103). */}
      <div
        key={`${effectiveMode}-${nonce}`}
        className="animate-in fade-in-0 slide-in-from-bottom-1 duration-200 ease-enter motion-reduce:animate-none"
      >
        <LaborComposerBody
          mode={effectiveMode}
          onAdd={onAdd}
          disabled={disabled}
          onAdded={() => setNonce((n) => n + 1)}
          catalog={catalog}
          modalLayout={modalLayout}
        />
      </div>
    </div>
  )
}

function LaborComposerBody({ mode, onAdd, disabled, onAdded, catalog, modalLayout }: {
  mode: "labor" | "external_labor"; onAdd: (draft: Row) => Promise<boolean>; disabled: boolean; onAdded: () => void; catalog: LaborCatalogRow[]; modalLayout: boolean
}) {
  const vat = useVat()
  const [draft, setDraft] = useState<Row>(() => emptyDraft(mode, "manual", vat.defaultLiable))
  const [submitting, setSubmitting] = useState(false)
  const onCell: OnCell = (_row, patch) => setDraft((d) => ({ ...d, ...patch }))
  // İşçilikte araç bağı yok; useRowEditor yalnız fiyat/toplam mantığı için.
  const ed = useRowEditor(draft, undefined, false, onCell, true)
  const isExternal = mode === "external_labor"

  async function submit() {
    if (!draft.name.trim() || submitting) return
    setSubmitting(true)
    // Atölyenin tanımlı işçiliğine birebir eşleşme → katalog rozeti; değilse manuel.
    const isDefined = mode === "labor" && catalog.some((e) => e.name === draft.name.trim())
    const ok = await onAdd({ ...draft, source: isDefined ? "catalog" : "manual" })
    if (ok) onAdded()
    else setSubmitting(false)
  }

  const nameField = (
    <Field label={isExternal ? "Dış İşçilik" : "İşçilik"} className={modalLayout ? "min-w-0" : "sm:flex-1 sm:min-w-[16rem]"}>
      {isExternal ? (
        <Input
          value={draft.name}
          onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
          placeholder="Dış işçilik adı (ör. dış atölye kaporta)"
          title={draft.name || undefined}
          disabled={disabled}
        />
      ) : (
        <LaborAutocompleteField draft={draft} onCell={onCell} disabled={disabled} catalog={catalog} />
      )}
    </Field>
  )
  const detailFields = (
    <>
      <Field label="Miktar"><QtyStepper row={draft} editable onCell={onCell} size="default" /></Field>
      {vat.perLine && (
        <Field label="KDV"><div className="flex h-(--control-h) items-center"><VatCell row={draft} ed={ed} onCell={onCell} /></div></Field>
      )}
      {isExternal && (
        <Field label="Alış Fiyatı"><CostPriceInput row={draft} onCell={onCell} /></Field>
      )}
      <Field label={isExternal ? "Satış Fiyatı" : "Birim Fiyat"}><PriceField row={draft} ed={ed} wide size="default" /></Field>
    </>
  )
  const actions = (
    <>
      <TotalPreview lineTotal={ed.grossLineTotal} vatKurus={ed.vatKurus} />
      <AddButton draft={draft} onSubmit={submit} submitting={submitting} disabled={disabled} />
    </>
  )

  if (modalLayout) {
    return (
      <div className="space-y-4">
        <div className={cn(
          "grid grid-cols-1 items-end gap-3",
          isExternal ? "sm:grid-cols-[minmax(0,1fr)_auto_auto_auto_auto]" : "sm:grid-cols-[minmax(0,1fr)_auto_auto_auto]",
        )}>
          {nameField}
          <div className="flex flex-wrap items-end gap-3 sm:contents">{detailFields}</div>
        </div>
        <div className="flex items-center justify-between gap-3 border-t border-border pt-3">{actions}</div>
      </div>
    )
  }

  // Tek-satır inline composer (md+): [ad — esner] · Miktar · Birim Fiyat · Toplam · Ekle.
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
      {nameField}
      <div className="flex items-end gap-3">
        {detailFields}
      </div>
      <div className="flex flex-col gap-2 sm:ml-auto sm:flex-row sm:items-center sm:gap-3">
        {actions}
      </div>
    </div>
  )
}

// ── Birleşik parça composer: saf Odoo-tarzı arama kutusu. Katalog eşleşmesi
// seçme / Oluştur "X" / Oluştur & Düzenle — hepsi doğrudan addItem çağırır.
// Satır anında listeye düşer; miktar/fiyat/marka/kategori satır-içinde düzenlenir.
// Başarılı eklemeden sonra kutu temizlenir + odak korunur (kontrollü value="").
function UnifiedPartComposer({ vehicle, onAdd, disabled, onShowDetail }: {
  vehicle?: PickerVehicle; onAdd: (draft: Row) => Promise<boolean>; disabled: boolean
  onShowDetail: OnShowDetail
}) {
  const [name, setName] = useState("")
  const [filter, setFilter] = useState<PartFilter>({})
  const [tecdocOpen, setTecdocOpen] = useState(false)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  // Yeni satırın KDV varsayılanı (BAK-75) — taslak listeye düşmeden önce
  // yazılır ki iyimser satır bir an KDV'li görünmesin.
  const vat = useVat()
  const submittingRef = useRef(false)
  // Bu modal oturumunda açılan stok kartının kodu (yeniden denemede ikinci kart
  // açılmasını engeller). Modal her açılışta sıfırlanır.
  const createdPartSkuRef = useRef<string | null>(null)
  const access = useAddonAccess()
  const catalogLocked = !access.has("partsCatalog")
  // Parça kataloğu kapalıysa TecDoc kimliği uçlara verilmez (sessiz 403 yok, #853).
  const tecdocTypeId = useTecdocTypeId(vehicle?.catalogVehicleTypeId)
  const linked = tecdocTypeId != null
  const { prefetching, refreshSignal, handleResultsCount } = useVehiclePartsPrefetch(linked, vehicle?.id)

  // #157 — araca bağlı olmayan (kendi stoğumuzdan) bir parça eklenmeden önce
  // kullanıcıya sorulur. Onaysız ekleme yok: katalog dışı parça yanlış araca
  // takılırsa sahada maliyeti yüksek.
  const [stockConfirm, setStockConfirm] = useState<StockPartLite | null>(null)

  /** Stok kartı → kalem taslağı. partId bağı stok düşümünü tetikler. */
  function stockDraft(p: StockPartLite): Partial<Row> & { source: "manual" } {
    return {
      source: "manual",
      name: p.name,
      sku: p.sku,
      brand: p.brand,
      unit: p.unit,
      unitPrice: p.salePrice,
      __partId: p.id,
    }
  }

  /** Arama sonucu → kalem taslağı; hem satır seçimi hem detay modalı kullanır. */
  function catalogDraft(a: ArticleSearchResult): Partial<Row> & { source: "catalog" } {
    return {
      source: "catalog",
      name: a.productName,
      sku: a.articleNo,
      brand: a.supplierName || null,
      category: a.categoryName || null,
      categoryId: a.categoryId || null,
      tecdocArticleId: a.tecdocArticleId,
    }
  }

  /**
   * BakımX ürünü → kalem taslağı (BAK-35). Alanların TAMAMI `bakimxLineItemFields`
   * ten gelir: `partId` yok (BakımX stoğu atölyenin stoğu değil, düşüm
   * tetiklenmez), `categoryId` null (o kolon TecDoc düğüm id'si), fiyat
   * `purchasePriceKurus`'a yazılıp `unitPrice`'a ön-doldurulur. Gerekçeler tek
   * yerde: src/lib/parts/bakimx-item.ts.
   */
  function bakimxDraft(p: BakimxProductSummary): Partial<Row> & { source: "bakimx" } {
    const fields = bakimxLineItemFields(p)
    return {
      source: fields.source,
      name: fields.name,
      sku: fields.sku,
      brand: fields.brand,
      category: fields.category,
      categoryId: fields.categoryId,
      unit: fields.unit,
      bakimxProductId: fields.bakimxProductId,
      purchasePriceKurus: fields.purchasePriceKurus,
      unitPrice: fields.unitPrice,
    }
  }

  function getirbakimDraft(p: GetirbakimProduct): Partial<Row> & { source: "getirbakim" } {
    const fields = getirbakimLineItemFields(p)
    return {
      source: fields.source,
      name: fields.name,
      sku: fields.sku,
      brand: fields.brand,
      category: fields.category,
      categoryId: fields.categoryId,
      unit: fields.unit,
      getirbakimProductId: fields.getirbakimProductId,
      purchasePriceKurus: fields.purchasePriceKurus,
      unitPrice: fields.unitPrice,
    }
  }

  // Tek ekleme yolu: emptyDraft üzerine partial'ı bindir → addItem. Başarıda kutuyu sıfırla.
  async function add(partial: Partial<Row> & { source: DraftSource }): Promise<boolean> {
    if (submittingRef.current || !partial.name?.trim()) return false
    submittingRef.current = true
    setSubmitting(true)
    const ok = await onAdd({ ...emptyDraft("part", partial.source, vat.defaultLiable), ...partial, name: partial.name.trim() })
    submittingRef.current = false
    setSubmitting(false)
    if (ok) { setName(""); setFilter({}) }
    return ok
  }

  /**
   * "Oluştur & Düzenle" modalının gönderimi. Anahtar açıksa ÖNCE kalıcı stok
   * kartı açılır, sonra kalem eklenir: kod çakışması gibi hatalar hiçbir şey
   * eklenmeden yakalansın ve kullanıcı modalda kodu düzeltebilsin. Kart açıldıktan
   * sonra kalem ekleme başarısız olursa (ör. iş emri bu arada kilitlenmişse) kart
   * kalır — hata üstteki uyarı alanında görünür, tekrar denemede aynı kodla ikinci
   * kart açılamaz.
   *
   * Hata mesajı döndürmek modalı AÇIK bırakır; null dönüşü başarıyı bildirir.
   */
  async function submitManualDraft(d: ManualPartDraft): Promise<string | null> {
    const sku = d.sku?.trim() || null
    // Kart açıldıktan sonra kalem ekleme takılırsa kullanıcı aynı modalda tekrar
    // dener; ikinci denemede aynı kodla kart AÇILMAZ (yoksa kendi açtığı kart
    // "bu kod zaten kullanılıyor" diyip kullanıcıyı çıkmaza sokardı). Kod
    // değiştirilirse ref eşleşmez ve yeni kart açılır.
    if (d.createStockItem && sku !== createdPartSkuRef.current) {
      if (submittingRef.current) return null
      submittingRef.current = true
      setSubmitting(true)
      try {
        const fd = new FormData()
        fd.set("sku", sku ?? "")
        fd.set("name", d.name)
        if (d.brand) fd.set("brand", d.brand)
        if (d.category) fd.set("category", d.category)
        if (d.unitPrice != null) fd.set("salePrice", String(d.unitPrice))
        const res = await createQuickPartAction(fd)
        // NOT: sadece `"error" in res` yazılır — `&& res.error` eklemek birleşim
        // tipini erken dönüşten sonra daraltmaz ve başarı dalındaki alanlar derlenmez.
        if ("error" in res) return res.error
        createdPartSkuRef.current = res.sku
        toast.success(`Stok kartı oluşturuldu · ${res.sku}`)
      } finally {
        submittingRef.current = false
        setSubmitting(false)
      }
    }
    // Kalem karta BAĞLANMAZ (partId yok): stok düşümü tetiklenmesin diye —
    // gerekçe createQuickPartAction başlığında.
    const ok = await add({
      source: "manual",
      name: d.name,
      sku,
      brand: d.brand,
      category: d.category,
      categoryId: d.categoryId,
      quantity: d.quantity,
      unit: d.unit,
      unitPrice: d.unitPrice,
    })
    if (ok) setDialogOpen(false)
    // Ekleme hatası TOAST ile bildirilir, modal içine yazılmaz: modaldeki satır-içi
    // hata alanı stok kodu alanına bağlıdır (aria-invalid) ve buradaki hatanın kodla
    // ilgisi yok. Ayrıntılı sunucu mesajı arkadaki uyarı alanında (onError) durur.
    if (!ok) toast.error("Kalem eklenemedi. Lütfen tekrar deneyin.")
    return null
  }

  return (
    <div className="space-y-3">
      {catalogLocked && access.showUpsell && <CatalogLockedNote showUpsell />}
      {!linked && !catalogLocked && (
        // Bağlama yolu burada da dursun: aksi hâlde katalogsuz araçta kullanıcı
        // "sınırlı" uyarısıyla baş başa kalıyor (VinLinkPrompt yalnız
        // TecdocPartPicker içinde ve o da `linked` iken basılıyordu).
        // #1099 — tek satırlık uyarı kartı; telefonda klavye açıkken gizlenir
        // (söküp takılmaz, aday listesi korunur).
        <HideOnSheetKeyboard>
          {vehicle ? <VinLinkPrompt vehicle={vehicle} variant="card" /> : <CatalogUnlinkedCard />}
        </HideOnSheetKeyboard>
      )}

      <PartSearchInput
        value={name}
        sku={null}
        vehicleTypeId={tecdocTypeId}
        supplierId={filter.supplierId ?? null}
        categoryId={filter.categoryId ?? null}
        disabled={disabled}
        placeholder="Parça no, adı, marka veya OEM ara…"
        plain
        onNameChange={setName}
        onSelectArticle={(a) => void add(catalogDraft(a))}
        onSelectStockPart={(p) => setStockConfirm(p)}
        onSelectBakimxProduct={(p) => void add(bakimxDraft(p))}
        onSelectGetirbakimProduct={(p) => void add(getirbakimDraft(p))}
        onShowDetail={(a) =>
          onShowDetail({ target: toDetailTarget(a, vehicle), onSelect: () => void add(catalogDraft(a)) })
        }
        onCommit={() => { if (name.trim()) void add({ source: "manual", name }) }}
        onClear={() => { setName(""); setFilter({}) }}
        showClear={!!name}
        // BAK-35 — seçici araç kataloğa bağlı olmasa da açılabilir: BakımX dalı
        // araçtan bağımsız çalışır, modal içinde VIN bağlama yolu da duruyor.
        onSearchClick={vehicle ? () => setTecdocOpen(true) : undefined}
        searchDisabled={!vehicle}
        searchTitle={linked ? "Katalogdan seç" : "BakımX ürünlerinden seç"}
        showCreate
        onCreate={(text) => void add({ source: "manual", name: text })}
        onCreateEdit={(text) => { setName(text); createdPartSkuRef.current = null; setDialogOpen(true) }}
        refreshSignal={refreshSignal}
        onResultsCount={handleResultsCount}
      />

      {/* #157 — araca bağlı olmayan parçada onay. Stok adedi burada gösterilir:
          sunucu stok yetmezse eklemeyi tümüyle reddediyor, kullanıcı bunu
          reddedilmeden ÖNCE görsün. */}
      <AlertDialog open={stockConfirm != null} onOpenChange={(o) => { if (!o) setStockConfirm(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bu parça bu araca bağlı değil</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{stockConfirm?.name}</span> kendi stok
              kartlarınızdan geliyor; aracın katalog listesinde yer almıyor. Uygun olduğundan emin
              misiniz?
              {stockConfirm != null && (
                <span className="mt-2 block">
                  Mevcut stok: {stockConfirm.stockQty} {stockConfirm.unit}
                  {stockConfirm.stockQty <= 0 && " — stok yok, ekleme reddedilebilir."}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const p = stockConfirm
                setStockConfirm(null)
                if (p) void add(stockDraft(p))
              }}
            >
              Yine de ekle
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {prefetching && (
        <p className="flex items-center gap-1.5 px-1 text-xs text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          Araca uygun parçalar hazırlanıyor…
        </p>
      )}

      {/* Katalog picker (🔍). TecDoc dalı yalnız araç kataloğa bağlıysa dolar;
          BakımX dalı her koşulda çalışır (BAK-35), bu yüzden picker artık
          `linked` şartına bağlı DEĞİL. */}
      {vehicle && (
        <TecdocPartPicker
          vehicle={vehicle}
          hideTrigger
          open={tecdocOpen}
          onOpenChange={setTecdocOpen}
          onSelectBakimx={(p) => {
            void add(bakimxDraft(p))
            setTecdocOpen(false)
          }}
          onSelectGetirbakim={(p) => {
            void add(getirbakimDraft(p))
            setTecdocOpen(false)
          }}
          onSelect={(sel) => {
            void add({
              source: "catalog",
              name: sel.name,
              sku: sel.articleNo,
              brand: sel.supplierName,
              category: sel.categoryName || null,
              categoryId: sel.categoryId || null,
              tecdocArticleId: sel.tecdocArticleId,
            })
            setTecdocOpen(false)
          }}
          onShowDetail={(a) =>
            onShowDetail({
              target: toDetailTarget(a, vehicle),
              onSelect: () => {
                void add({
                  source: "catalog",
                  name: a.productName,
                  sku: a.articleNo,
                  brand: a.supplierName,
                  categoryId: null,
                  tecdocArticleId: a.tecdocArticleId,
                })
                setTecdocOpen(false)
              },
            })
          }
        />
      )}

      {/* Oluştur & Düzenle modalı. */}
      <ManualPartDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initialName={name}
        vehicleTypeId={tecdocTypeId}
        submitting={submitting}
        onSubmit={submitManualDraft}
      />
    </div>
  )
}

// Boş liste: pasif "kalem yok" metni yerine tecrübesiz kullanıcıyı doğru
// sekmeye yönlendiren boş durum (masaüstü tablo hücresi + mobil aynı bileşen).
function EmptyItemsHint({ locked }: { locked: boolean }) {
  return (
    <div className="flex items-center justify-center gap-2 py-4 text-center sm:flex-col sm:gap-1.5 sm:py-8">
      <PackageSearch className="size-5 text-muted-foreground/40 sm:size-8" />
      <p className="text-sm font-medium text-foreground">Henüz kalem eklenmedi</p>
      {!locked && (
        <p className="hidden text-xs text-muted-foreground sm:block">
          Yukarıdaki <span className="font-semibold text-foreground">Parça</span> kutusundan arayarak veya
          {" "}<span className="font-semibold text-foreground">Oluştur</span> ile ekleyerek başlayın
        </p>
      )}
    </div>
  )
}

/** Composer'ın anlık toplamı — satır sütunuyla aynı sözleşme: tutar KDV DAHİL. */
function TotalPreview({ lineTotal, vatKurus }: { lineTotal: number | null; vatKurus: number | null }) {
  if (lineTotal == null) return null
  return (
    <span className="flex flex-col text-sm text-muted-foreground">
      <span>
        Toplam: <span className="font-semibold tabular-nums text-foreground">{formatTRY(lineTotal)}</span>
      </span>
      {vatKurus != null && vatKurus > 0 && <VatHint vatKurus={vatKurus} included />}
    </span>
  )
}

/**
 * Satırın tutarının ALTINDA duran küçük KDV notu (BAK-75 §3).
 *
 * Yazılışı ÜSTÜNDEKİ rakama göre değişir, yoksa not yanlış okunur:
 * - `included` yok → üstteki NET (birim fiyat), KDV onun ÜSTÜNE biner: "+₺20,00 KDV".
 * - `included` var → üstteki BRÜT (satır toplamı), KDV onun İÇİNDE: "₺20,00 KDV dahil".
 */
function VatHint({ vatKurus, className, included }: { vatKurus: number; className?: string; included?: boolean }) {
  return (
    <span className={cn("text-[11px] leading-tight tabular-nums text-muted-foreground", className)}>
      {included ? `${formatTRY(vatKurus)} KDV dahil` : `+${formatTRY(vatKurus)} KDV`}
    </span>
  )
}

// ── Satır-editör paylaşılan mantığı ─────────────────────────────────────────
// Masaüstü <tr>, mobil kart VE composer aynı state/işleyicileri bu hook'tan alır.
function useRowEditor(
  row: Row,
  vehicle: PickerVehicle | undefined,
  locked: boolean,
  onCell: OnCell,
  /** Composer: yeni satırın önizlemesi tick'in belgeye yazacağı oranı gösterir. */
  pending = false
) {
  const isPart = row.type === "part"
  const editable = !locked
  // Katalogdan seçilmiş parçanın KİMLİĞİ (parça no / marka / kategori) kilitlidir:
  // elle değiştirilirse satır ⓘ detay, fiyat karşılaştırma ve siparişte yanlış
  // parçayı işaret eder. Satır `name` (görünen tanım) transaction-only
  // override'dır — fatura/PDF için serbest; katalog ürün kartı değişmez.
  // Sunucu sku/marka/kategori overwrite'ını reddeder (updateOrderItemAction).
  // `tecdocArticleId` YALNIZ TecDoc seçiminde, `bakimxProductId` YALNIZ BakımX
  // seçiminde dolar; ikisi de katalog kimliği.
  const identityLocked = isPart && (
    row.tecdocArticleId != null || row.bakimxProductId != null || row.getirbakimProductId != null
  )
  const catalogTypeId = useTecdocTypeId(vehicle?.catalogVehicleTypeId)
  const linked = catalogTypeId != null
  const [editingPrice, setEditingPrice] = useState(false)
  const [priceDraft, setPriceDraft] = useState("")
  const [tecdocOpen, setTecdocOpen] = useState(false)
  const [filter, setFilter] = useState<PartFilter>({})

  const lineTotal = row.totalPrice != null && row.totalPrice > 0
    ? row.totalPrice
    : (row.unitPrice != null && row.unitPrice > 0 ? Math.round(row.unitPrice * row.quantity) : null)

  // BAK-75 — YAZILAN VE GÖSTERİLEN TUTAR HER ZAMAN NET. #311'in net↔brüt çevrimi
  // kaldırıldı: ₺100 yazan kullanıcı satırda ₺100 okur, ₺83,33 değil.
  //
  // BAK-55'in koşulu bu modelde de tutar — satırda görünen rakamın Genel
  // Toplam'da karşılığı vardır: net tutar Ara Toplam'a, `vatKurus` ise (tick
  // açıksa) KDV satırına gider. İki rakam da aynı `includeVat` bayrağından
  // beslenir; #354'ün kaldırdığı kopukluk bu yüzden geri gelmiyor.
  const vatCtx = useVat()
  const taxBps = pending ? vatCtx.pendingTaxBps : vatCtx.taxBps
  const vatLiable = row.includeVat !== false
  const vatKurus = vatLiable ? lineVatKurus(lineTotal, taxBps) : null

  // "Toplam" sütunu KDV DAHİL okunur (BAK-75 takibi). Kullanıcının satırda
  // gördüğü tutar cebinden çıkacak tutar olmalı; net toplam yazan sütun,
  // üstteki Genel Toplam ile tutmuyormuş gibi görünüyordu (4×₺100 satır,
  // ₺480 Genel Toplam). Tick kapalıyken brüt = net, sütun değişmez.
  //
  // Bu YALNIZ GÖSTERİMDİR: `vatKurus` satır bazlı hesaplanır, belge KDV'si ise
  // toplam matraha bir kez uygulanır (bkz. line-vat.ts). Genel Toplam'ı
  // besleyen tek yer totals.ts'tir, bu rakam değil.
  const grossLineTotal = lineTotal == null ? null : lineTotal + (vatKurus ?? 0)

  // BAK-91 — alış fiyatı kayıtlı kalemde (dış alım / BakımX) satış fiyatı hâlâ
  // maliyete eşit mi, altında mı. İkisi de NET kuruş olduğu için doğrudan
  // kıyaslanır; satırda gösterilen birim fiyat da net (BAK-75), yani kullanıcının
  // gördüğü iki rakam aynı tabandadır.
  const marginState = purchaseMarginState(row)

  function startPrice() { setPriceDraft(toPriceDraft(row.unitPrice)); setEditingPrice(true) }
  function commitPrice() {
    setEditingPrice(false)
    // Alan artık düz metin (bkz. PriceField): normal TRY girdisi mevcut parser'a,
    // işlem içeren girdi güvenli ifade ayrıştırıcısına gider.
    const entered = /[+*/×÷()]/.test(priceDraft) || /-(?!^)/.test(priceDraft)
      ? evaluateMoneyExpression(priceDraft)
      : parseTRYToKurus(priceDraft)
    if (entered == null || entered < 0) return
    if (entered !== row.unitPrice) onCell(row, { unitPrice: entered })
  }

  return {
    isPart, editable, identityLocked, linked, catalogTypeId, filter, setFilter,
    editingPrice, setEditingPrice, priceDraft, setPriceDraft,
    tecdocOpen, setTecdocOpen, lineTotal, grossLineTotal,
    vatLiable, vatKurus, marginState,
    startPrice, commitPrice,
  }
}

type RowEditor = ReturnType<typeof useRowEditor>

// ── Layout-bağımsız hücre içerikleri (masaüstü + mobil + composer ortak) ─────

// Liste satırındaki parçanın salt-okunur kimliği: [parça no] + ad.
// Kilitli emirlerde (teslim/iptal) kullanılır; düzenlenebilir emirlerde ad
// `PartNameField` ile transaction-only override edilir.
/**
 * BAK-104 — `oneLine`: masaüstü tablo satırında ad TEK satırda kalır ve taşarsa
 * kırpılır. Sarmalı ad satır yüksekliğini iki-üç katına çıkarıp aynı satırdaki
 * miktar/fiyat/toplam hücrelerini dikeyde kaydırıyor, tablo tırtıklı okunuyordu.
 * Tam ad `title`'da (hover ipucu) ve mobil kartta sarılı hâliyle görünür.
 */
function PartIdentity({ row, oneLine, hint = "Araç kabulü kilitli — parça tanımı değiştirilemez" }: { row: Row; oneLine?: boolean; hint?: string }) {
  // Kırpılan adda `title` ÖNCE tam adı vermeli: kullanıcı hover'da okumak
  // istediği şey kilit gerekçesi değil, görünmeyen ad.
  const title = oneLine ? `${row.name} — ${hint}` : hint
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center gap-x-1.5 gap-y-0.5 py-1",
        oneLine ? "flex-nowrap" : "flex-wrap",
      )}
      title={title}
    >
      {row.sku && (
        <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
          {row.sku}
        </span>
      )}
      <span
        className={cn(
          "min-w-0 text-sm font-medium text-foreground",
          oneLine ? "truncate" : "whitespace-normal break-words",
        )}
        data-pl="name"
      >
        {row.name}
      </span>
    </div>
  )
}

/** İş emri satırı görünen tanımı — katalog/stok kartını değiştirmez. */
function PartNameField({ row, onCell, size = "compact", id, oneLine, appearance }: {
  row: Row; onCell: OnCell
  /** Liste satırında compact; düzenleme modalında (etiketli form alanı) default. */
  size?: "default" | "compact"
  /** Modalda `Label htmlFor` bağı. */
  id?: string
  oneLine?: boolean; appearance?: InputAppearance
}) {
  const [draft, setDraft] = useState(row.name)
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sunucudan doğrulanan tanımı taslağa taşır
    setDraft(row.name)
  }, [row.name])

  function commit() {
    const name = draft.trim()
    if (!name) {
      setDraft(row.name)
      return
    }
    setDraft(name)
    if (name !== row.name) onCell(row, { name })
  }

  const hint =
    "Yalnız bu araç kabulü ve çıktılarda görünür; katalog / stok tanımı değişmez"

  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center gap-x-1.5",
        oneLine ? "flex-nowrap" : "flex-wrap",
      )}
      title={hint}
    >
      {row.sku && (
        <span className="shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
          {row.sku}
        </span>
      )}
      <Input
        value={draft}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") event.currentTarget.blur()
          if (event.key === "Escape") {
            setDraft(row.name)
            event.currentTarget.blur()
          }
        }}
        id={id}
        placeholder="Parça tanımı"
        aria-label="Parça tanımı"
        title={hint}
        size={size}
        appearance={appearance}
        className="min-w-0 flex-1"
      />
    </div>
  )
}

// Liste satırının ad hücresi. Düzenlenebilir emirde tüm parça kaynaklarında
// blur/Enter ile transaction-only tanım; işçilikte debounce'lu input.
//
// BAK-104 — satır-içi aksiyon ikonları (parça detayı ⓘ, tedarikçi fiyatı 🏷)
// BURADAN ÇIKARILDI. Ad hücresinin içinde durdukları için konumları satırdan
// satıra kayıyor (adın uzunluğuna göre), adın yerini yiyor ve dış alım
// satırında tür kolonundan taşan üçüncü ikonla üst üste biniyorlardı. Artık
// hepsi satırın sağındaki tek aksiyon grubunda (`RowActions`).
function PartField({ row, ed, onCell, oneLine, readOnlyHint, appearance }: {
  row: Row; ed: RowEditor; onCell: OnCell
  appearance?: InputAppearance
  /** Masaüstü tablo satırı: ad tek satırda kırpılır (bkz. PartIdentity). */
  oneLine?: boolean
  readOnlyHint?: string
}) {
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      {ed.isPart && ed.editable ? (
        <PartNameField row={row} onCell={onCell} oneLine={oneLine} appearance={appearance} />
      ) : ed.isPart ? (
        <PartIdentity row={row} oneLine={oneLine} hint={readOnlyHint} />
      ) : (
        <Input
          value={row.name}
          onChange={(e) => onCell(row, { name: e.target.value }, { debounce: true })}
          placeholder="İşçilik adı"
          disabled={!ed.editable || row.__saving}
          size="compact"
          appearance={appearance}
          data-pl="name"
        />
      )}
      {row.__saving && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground" />}
    </div>
  )
}

// Yükseklik kontrol ölçeğinden: satırda compact (32 / 28px), composer'da
// yanındaki varsayılan alanlarla aynı hizada default (44 / 36px). Çerçeve
// `border` değil içe dönük `outline`: yer kaplamaz, `icon-xs` (32 / 28px)
// düğmeler compact kutuya taşmadan sığar ve çerçeve düğmenin üstünde çizilir
// (#889 — 1px'lik kenarlık 30px'lik iç alan bırakıyor, düğme taşıyordu).
function QtyStepper({ row, editable, onCell, size = "compact", ghost = false }: {
  row: Row; editable: boolean; onCell: OnCell; size?: "default" | "compact"
  /** Satır hayaleti: çerçeve satır hover/odakta belirir (#952). */
  ghost?: boolean
}) {
  // Salt okunurda devre dışı adımlayıcı soluk görünüyor ve "+" kayboluyordu (#967):
  // değiştirilemeyen miktar düz metin olarak okunur.
  if (!editable) return <span className="text-sm tabular-nums">{row.quantity}</span>
  return (
    <div data-slot="qty-stepper" className={cn("inline-flex items-center rounded-(--control-radius) outline-1 -outline-offset-1 transition-colors", ghost ? "bg-transparent outline-transparent group-hover/field-row:outline-input group-focus-within/field-row:outline-input" : "bg-card outline-input dark:bg-input/30", size === "default" ? "h-(--control-h)" : "h-(--control-h-xs)")}>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Azalt"
        disabled={!editable || row.quantity <= 1}
        onClick={() => onCell(row, { quantity: row.quantity - 1 }, { debounce: true })}>
        <Minus />
      </Button>
      <span className="min-w-6 px-1 text-center text-xs font-medium tabular-nums">{row.quantity}</span>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Arttır"
        disabled={!editable}
        onClick={() => onCell(row, { quantity: row.quantity + 1 }, { debounce: true })}>
        <Plus />
      </Button>
    </div>
  )
}

/** `fill`: mobil kartta kolonu doldurur; tablo hücresinde `w-24`. */
function QuantityField({ row, editable, onCell, appearance, fill = false, size = "compact", id }: {
  row: Row; editable: boolean; onCell: OnCell; appearance?: InputAppearance; fill?: boolean
  /** Düzenleme modalında default (#1339). */
  size?: "default" | "compact"
  id?: string
}) {
  const unit = ORDER_ITEM_UNITS.find((candidate) => candidate === row.unit) ?? "adet"
  const [draft, setDraft] = useState(String(row.quantity))
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- sunucudan doğrulanan miktarı alan taslağına taşır
    setDraft(String(row.quantity))
  }, [row.quantity])
  if (!editable) return <span className="text-sm tabular-nums">{row.quantity}</span>
  function commit() {
    const quantity = Number(draft.replace(",", "."))
    const valid = Number.isFinite(quantity) && quantity > 0 && quantity <= 999
      && Math.round(quantity * 1000) === quantity * 1000
      && (isDivisibleOrderItemUnit(unit) || Number.isInteger(quantity))
    if (!valid) {
      setDraft(String(row.quantity))
      return
    }
    setDraft(String(quantity))
    if (quantity !== row.quantity) onCell(row, { quantity })
  }
  return (
    <Input
      type="text"
      inputMode="decimal"
      value={draft}
      id={id}
      aria-label={`${row.name || "Satır"} miktarı`}
      size={size}
      appearance={appearance}
      className={cn(fill ? "w-full" : "w-24", "text-center tabular-nums")}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
    />
  )
}

/** `fill`: mobil kartta Birim kolonunu doldurur; tablo hücresinde kompakt `w-24`. */
function UnitField({ row, editable, onCell, fill = false, appearance, size = "compact", id }: {
  row: Row; editable: boolean; onCell: OnCell; fill?: boolean; appearance?: "default" | "ghost"
  /** Düzenleme modalında default (#1339). */
  size?: "default" | "compact"
  id?: string
}) {
  const unit = ORDER_ITEM_UNITS.find((candidate) => candidate === row.unit) ?? "adet"
  if (row.type !== "part") return <span className="text-xs text-muted-foreground">—</span>
  if (!editable) return <span className="text-sm">{ORDER_ITEM_UNIT_LABELS[unit]}</span>
  return (
    <OrderItemUnitCombobox
      value={unit}
      id={id}
      ariaLabel={`${row.name || "Parça"} birimi`}
      size={size}
      appearance={appearance}
      className={fill ? "w-full" : "w-24"}
      isOptionDisabled={(candidate) =>
        (row.hasStockLink || !!row.__partId) && isDivisibleOrderItemUnit(candidate)}
      onValueChange={(next) => {
        onCell(row, {
          unit: next,
          ...(!isDivisibleOrderItemUnit(next) && !Number.isInteger(row.quantity) ? { quantity: Math.max(1, Math.round(row.quantity)) } : {}),
        })
      }}
    />
  )
}

/** Düzenlemeye açılan taslak: para birimi ve binlik ayraç YOK, ondalık virgüllü. */
function toPriceDraft(unitPriceKurus: number | null): string {
  return unitPriceKurus == null ? "" : String(kurusToLira(unitPriceKurus)).replace(".", ",")
}

// wide: composer/mobil'de sabit geniş genişlik (dar/sıkışık görünmesin). Masaüstü
// tablo hücresinde (dar kolon) varsayılan kompakt genişlik korunur.
// Kalem-butonuna basıp açma deseni yerine HER ZAMAN yazılabilir ₺ alanı —
// tecrübesiz kullanıcı fiyatın düzenlenebilir olduğunu görür. Odaklanınca lira
// taslağına geçer, blur/Enter'da kuruşa çevrilip commit edilir (useRowEditor).
//
// Düz shadcn `Input` — `type="number"` + ₺ eklentili InputGroup DEĞİL (BAK-53
// geri bildirimi): sayı girdisinin tarayıcı okları dar hücrede yer yiyor,
// tekerlek/ok tuşuyla fiyatı KAZARA değiştiriyor ve Türkçe klavyede virgüllü
// giriş ("120,50") tarayıcı tarafından geçersiz sayılıp sessizce boş
// gönderiliyordu. Metin alanında ₺ ve binlik ayraç GÖSTERİMDE kalır (odak yokken
// formatTRY), odaklanınca ham sayıya döner ve parseTRYToKurus her iki biçimi de
// okur.
//
// BAK-91 — alış fiyatı kayıtlı kalemde satış hâlâ maliyete eşit/altındaysa
// rakamın KENDİSİ renklenir: satır "hayalet" olduğu için kenarlık/zemin
// `appearance="ghost"` ile şeffaflanır (metin rengi ezilmez). Zararına satır
// destructive, revize edilmemiş satır warning — biri hata, öbürü hatırlatma.
const MARGIN_TONE: Record<PurchaseMarginState, string> = {
  none: "",
  unpriced: "",
  "at-cost": "text-warning-strong font-semibold",
  "below-cost": "text-destructive-strong font-semibold",
  "marked-up": "",
}

// size: satır hücresinde compact; composer'da (form alanı) default.
function PriceField({ row, ed, wide, fill, size = "compact", appearance }: {
  row: Row; ed: RowEditor; wide?: boolean; size?: "default" | "compact"
  /** Mobil kartta kolonu doldurur. */
  fill?: boolean
  appearance?: InputAppearance
}) {
  const tone = MARGIN_TONE[ed.marginState]
  if (!ed.editable) {
    return (
      <span data-slot="price-field" className={cn("text-sm tabular-nums", tone, row.unitPrice == null && "text-muted-foreground")}>
        {row.unitPrice != null ? formatTRY(row.unitPrice) : "—"}
      </span>
    )
  }
  return (
    <Input
      data-slot="price-field"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder="₺0,00"
      aria-label="Birim fiyat"
      size={size}
      appearance={appearance}
      className={cn("text-right tabular-nums", tone, fill ? "w-full" : wide ? "w-32" : "w-28")}
      value={ed.editingPrice ? ed.priceDraft : row.unitPrice != null ? formatTRY(row.unitPrice) : ""}
      onFocus={(e) => { if (!ed.editingPrice) ed.startPrice(); e.currentTarget.select() }}
      onChange={(e) => { if (!ed.editingPrice) ed.startPrice(); ed.setPriceDraft(e.target.value) }}
      onBlur={ed.commitPrice}
      onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur() }}
    />
  )
}

// Modalda fiyat ham TL taslağı olarak kalır. Liste editörünün odakta biçim
// değiştirmesi, dialog açıldıktan sonraki ilk yazıyı eski tutara ekleyebiliyor.
// Etiketli form alanı olduğu için ölçü default'tur (#1339).
function ModalPriceField({ row, onCell, id }: { row: Row; onCell: OnCell; id?: string }) {
  const [draft, setDraft] = useState(() => toPriceDraft(row.unitPrice))
  function commit() {
    const entered = /[+*/×÷()]/.test(draft) || /-(?!^)/.test(draft)
      ? evaluateMoneyExpression(draft)
      : parseTRYToKurus(draft)
    if (entered == null || entered < 0) {
      setDraft(toPriceDraft(row.unitPrice))
      return
    }
    if (entered !== row.unitPrice) onCell(row, { unitPrice: entered })
  }
  return (
    <Input
      data-slot="price-field"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder="₺0,00"
      id={id}
      aria-label="Birim fiyat"
      className="w-full text-right tabular-nums"
      value={draft}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
    />
  )
}

/**
 * Dış işçiliğin alış fiyatı girdisi (#749) — dışarıya ödenen, KDV hariç.
 *
 * Satış fiyatı hâlâ alışı izliyorsa (hiç girilmemiş ya da alışa eşit) onu da
 * birlikte günceller; elle kâr eklenmiş satış fiyatına dokunmaz. Sunucu aynı
 * kuralı uygular (external-labor-cost.ts) — burada yalnız anında görünsün diye.
 * Boş bırakmak "değiştirme" demektir: alış silinip satış 0'a inmesin.
 */
// size: composer'da ve düzenleme modalında (etiketli form alanı) default.
function CostPriceInput({ row, onCell, id, size = "default" }: {
  row: Row; onCell: OnCell; id?: string; size?: "default" | "compact"
}) {
  const [draft, setDraft] = useState(() => toPriceDraft(row.purchasePriceKurus ?? null))
  function commit() {
    if (!draft.trim()) {
      setDraft(toPriceDraft(row.purchasePriceKurus ?? null))
      return
    }
    const entered = /[+*/×÷()]/.test(draft) || /-(?!^)/.test(draft)
      ? evaluateMoneyExpression(draft)
      : parseTRYToKurus(draft)
    if (entered == null || entered < 0) {
      setDraft(toPriceDraft(row.purchasePriceKurus ?? null))
      return
    }
    if (entered === row.purchasePriceKurus) return
    const current = { unitPrice: row.unitPrice, purchasePriceKurus: row.purchasePriceKurus ?? null }
    onCell(row, salePriceFollowsCost(current)
      ? { purchasePriceKurus: entered, unitPrice: entered }
      : { purchasePriceKurus: entered })
  }
  return (
    <Input
      id={id}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      placeholder="₺0,00"
      aria-label="Alış fiyatı (KDV hariç)"
      size={size}
      className="w-32 text-right tabular-nums"
      value={draft}
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => { if (event.key === "Enter") event.currentTarget.blur() }}
    />
  )
}

/**
 * Birim Fiyat + (tick açıksa) altında küçük KDV notu (BAK-75 §3).
 *
 * Not BİRİM fiyatın değil SATIRIN KDV'sidir (miktarla çarpılmış): kullanıcının
 * Genel Toplam'da göreceği rakam bu. Miktar 1 iken ikisi zaten aynı.
 */
function PriceCell({ row, ed, wide, align = "end", appearance }: {
  row: Row; ed: RowEditor; wide?: boolean; align?: "end" | "start"
  appearance?: InputAppearance
}) {
  return (
    <div className={cn("flex flex-col gap-0.5", align === "end" ? "items-end" : "items-start")}>
      <PriceField row={row} ed={ed} wide={wide} appearance={appearance} />
      {ed.vatKurus != null && ed.vatKurus > 0 && <VatHint vatKurus={ed.vatKurus} className="pr-2.5" />}
      <PurchaseCostHint row={row} ed={ed} />
    </div>
  )
}

/**
 * Alış fiyatı ipucu (BAK-91) — birim fiyatın altında "Alış ₺300,00".
 *
 * İki işi birden yapar: fiyat revize edilmemişken uyarır, revize edildikten
 * SONRA da maliyeti görünür tutar (kullanıcı isteği: "satın alma fiyatını da bir
 * yerde görmeye devam edebilmesi lazım"). Alımın tedarikçi/tarih/fiş fotoğrafı
 * detayı hâlâ satır aksiyonlarındaki 🧾 "Satın alma detayı" adımında (bkz.
 * `RowActions`) — burası yalnız rakam, çünkü kapanışta bakılan şey rakam.
 *
 * Tutar NET'tir (KDV hariç) ve üstündeki birim fiyat da net gösterilir (BAK-75)
 * — iki rakam aynı tabanda, göz kıyaslaması doğru.
 */
function PurchaseCostHint({ row, ed }: { row: Row; ed: RowEditor }) {
  const state = ed.marginState
  if (!showsPurchaseCost(state)) return null
  const cost = row.purchasePriceKurus
  if (cost == null) return null

  const warn = needsMarkup(state)
  const percent = purchaseMarginPercent(row)
  const hint = purchaseMarginHint(state)
  const tooltip = [
    `Alış fiyatı: ${formatTRY(cost)} (KDV hariç)`,
    percent != null && !warn ? `Kâr marjı: %${percent}` : null,
    hint,
  ].filter(Boolean).join(" · ")

  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={tooltip}
        className={cn(
          "inline-flex max-w-full items-center gap-1 rounded-md text-[11px] leading-tight tabular-nums",
          state === "below-cost"
            ? "font-medium text-destructive-strong"
            : state === "at-cost"
              ? "font-medium text-warning-strong"
              : "text-muted-foreground",
        )}
      >
        {warn && <AlertTriangle className="size-3 shrink-0" />}
        <span className="truncate">Alış {formatTRY(cost)}</span>
      </TooltipTrigger>
      <TooltipContent>{tooltip}</TooltipContent>
    </Tooltip>
  )
}

/**
 * "Toplam" hücresi — tutar KDV DAHİL, altında bunu söyleyen küçük not.
 *
 * Not olmadan sütun yanıltıcı: aynı satırda birim fiyat NET yazıyor, tick'e göre
 * toplam brütleşiyor; hangisinin hangisi olduğu rakamdan okunmuyordu.
 */
function TotalField({ lineTotal, strong, vatIncluded }: {
  lineTotal: number | null
  strong?: boolean
  vatIncluded?: boolean
}) {
  return (
    <span className="inline-flex flex-col items-end">
      <span className={cn(
        "tabular-nums",
        strong ? "text-[15px] font-bold tracking-tight" : "text-sm font-semibold",
        lineTotal == null ? "text-xs font-normal text-muted-foreground" : "text-foreground",
      )}>
        {lineTotal != null ? formatTRY(lineTotal) : "—"}
      </span>
      {lineTotal != null && vatIncluded && (
        <span className="text-[11px] leading-tight text-muted-foreground">KDV dahil</span>
      )}
    </span>
  )
}

// Tür çipi: tarama kolaylığı için tipe göre renkli ikon+etiket rozeti (mobil kart
// başlığı). Parça=lacivert, İşçilik=amber, Dış İşçilik=mor.
function TypeChip({ type }: { type: ItemType }) {
  const cfg: Record<ItemType, { Icon: typeof Wrench; cls: string }> = {
    part: { Icon: PackagePlus, cls: "bg-primary/10 text-primary-strong" },
    labor: { Icon: Wrench, cls: "bg-item-labor/10 text-item-labor-strong" },
    external_labor: { Icon: ExternalLink, cls: "bg-item-external/10 text-item-external-strong" },
  }
  const { Icon, cls } = cfg[type]
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-xs font-medium", cls)} data-pl="type">
      <Icon className="size-3.5" /> {TYPE_LABELS[type]}
    </span>
  )
}

// Kalemin kaynağını gösteren küçük rozet: katalog / manuel / dış alım / BakımX.
// Tooltip masaüstünde hover, mobilde dokun(focus)-ile açılır. source=null → rozet yok.
function SourceBadge({ source }: { source: OrderItem["source"] }) {
  if (!source) return null
  const map = {
    catalog: { Icon: PackageCheck, label: "TecDoc kataloğundan eklendi", cls: "text-primary" },
    manual: { Icon: PencilLine, label: "Manuel eklendi", cls: "text-muted-foreground" },
    purchase: { Icon: ShoppingCart, label: "Dışarıdan alındı", cls: "text-primary" },
    bakimx: { Icon: Store, label: "BakımX kataloğundan eklendi", cls: "text-primary" },
    getirbakim: { Icon: Truck, label: "GetirBakım'dan eklendi", cls: "text-primary" },
  } as const
  const { Icon, label, cls } = map[source]
  return (
    <Tooltip>
      <TooltipTrigger
        aria-label={label}
        className={cn("inline-flex size-6 shrink-0 items-center justify-center rounded-md", cls)}
        data-pl="source"
      >
        <Icon className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

/** Teknisyen kalemi yaptıysa görünen salt-okunur rozet (ofis işaretleyemez). */
function DoneBadge({ completedAt, className }: { completedAt?: string | null; className?: string }) {
  if (!completedAt) return null
  // Tür kolonu dar; damga ad kolonunun altında kendi satırında durur (çipler arasına
  // sıkışınca satır kayıyordu). Zaman damgası ofisin "ne zaman bitti" sorusunu karşılar.
  const stamp = formatTrDateTime(completedAt)
  return (
    <span className={cn("inline-flex items-center gap-1 text-[11px] font-medium text-success-strong", className)}>
      <Check className="size-3 shrink-0" />
      Yapıldı
      <span className="font-normal text-muted-foreground">· {stamp}</span>
    </span>
  )
}

function ProcurementBadge({ procurement }: { procurement?: OrderItem["externalProcurement"] }) {
  const router = useRouter()
  const [busy, setBusy] = useState<"cancel" | "refresh" | null>(null)
  if (!procurement) return null
  const label = procurementStatusLabel(procurement)
  const cancelAction = procurementCancelAction(procurement)
  async function post(action: "cancel" | "refresh") {
    return branchFetch("/api/orders/external-procurements", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action, procurementId: procurement!.id }) })
  }
  async function cancel() {
    setBusy("cancel")
    try {
      const result = await readCancellationResponse(await post("cancel"))
      toast.success(result.cancellation === "CANCELLED" ? "GetirBakım siparişi iptal edildi." : "İptal talebi GetirBakım'a iletildi.")
    } catch (error) { toast.error(userErrorMessage(error, "İptal isteği iletilemedi. Lütfen tekrar deneyin.")) }
    finally { setBusy(null); router.refresh() }
  }
  // Contract v2.0 has no webhooks: pull the current state from GetirBakım.
  async function refresh() {
    setBusy("refresh")
    try {
      const response = await post("refresh")
      if (!response.ok) {
        const data = await response.json().catch(() => null) as { error?: string } | null
        throw new UserFacingError(data?.error || "Durum güncellenemedi.")
      }
      router.refresh()
    } catch (error) { toast.error(userErrorMessage(error, "Durum güncellenemedi. Lütfen tekrar deneyin.")) }
    finally { setBusy(null) }
  }
  return (
    <span className="mt-1.5 flex flex-wrap items-center gap-2 text-sm" data-pl="procurement">
      <span className={cn(surface.pill, surface[`tone-${procurementPillTone(procurement)}`])}>{label}</span>
      {procurement.grossKurus != null ? (
        <span className="text-xs tabular-nums text-muted-foreground">
          {formatTRY(procurement.grossKurus)}
          {procurement.shippingKurus ? ` · kargo ${formatTRY(procurement.shippingKurus)} dahil` : ""}
        </span>
      ) : null}
      {procurementCanRefresh(procurement) ? <Button type="button" variant="link" size="inline" disabled={busy !== null} onClick={() => void refresh()}>{busy === "refresh" ? "Güncelleniyor…" : "Durumu güncelle"}</Button> : null}
      {cancelAction ? <Button type="button" variant="link" size="inline" className="text-destructive-strong" disabled={busy !== null} onClick={() => void cancel()}>{busy === "cancel" ? "İletiliyor…" : cancelAction === "cancel" ? "Siparişi iptal et" : "İptal talep et"}</Button> : null}
    </span>
  )
}

// Başarılı otosave ("Kaydedildi") veya yeni ekleme ("Eklendi") sonrası 2 sn'lik
// onay işareti. Masaüstünde dar kolonlara sığması için iconOnly, mobil kart
// başlığında metinli sürüm.
function RowFlash({ kind, iconOnly }: { kind?: FlashKind | null; iconOnly?: boolean }) {
  if (!kind) return null
  const label = FLASH_LABELS[kind]
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-success-strong"
      title={label}
      aria-live="polite"
    >
      <CheckCircle2 className={cn("size-3.5", MOTION.confirmPop)} />
      {!iconOnly && label}
    </span>
  )
}

// ── Satır aksiyonları: tek grup, en çok iki dokunma hedefi (BAK-104) ─────────
/**
 * Bir kalem satırının TÜM aksiyonları burada toplanır: parça detayı, tedarikçi
 * fiyat karşılaştırma, satın alma detayı ve sil.
 *
 * Neden tek grup: aksiyonlar önceden üç ayrı yere dağılmıştı (ⓘ ve 🏷 ad
 * hücresinin içinde, satın alma 🏷'i tür kolonunda, sil en sağda). Sonuç, dış
 * alım satırında tür kolonunun taşıp ikonun marka alanının üstüne binmesi ve
 * ikonların satırdan satıra yer değiştirmesiydi (Kızıldağ Oto geri bildirimi).
 *
 * İkiyi geçen aksiyon `splitRowActions` ile ⋯ menüsüne iner → aksiyon kolonu
 * her satırda aynı genişlikte, dokunma hedefleri ayrık kalır.
 *
 * Ayrıca satın alma detayı artık 🏷 (Tags) değil 🧾 (ReceiptText) ikonu
 * kullanır: aynı satırda tedarikçi fiyat karşılaştırma da 🏷 idi, iki farklı
 * aksiyon ayırt edilemiyordu.
 */
function RowActions({ row, ed, orderId, vehicle, onRemove, onShowDetail, onEdit, canDelete, menuOnly = false }: {
  row: Row
  ed: RowEditor
  orderId?: string
  vehicle?: PickerVehicle
  onRemove: (row: Row) => void
  onShowDetail: OnShowDetail
  onEdit?: (row: Row) => void
  canDelete?: boolean
  /** Tüm aksiyonlar tek ⋯ menüsünde, satır içi ikon yok (kompakt satır, #968). */
  menuOnly?: boolean
}) {
  const [priceOpen, setPriceOpen] = useState(false)
  const [purchaseOpen, setPurchaseOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const actions: Array<{
    key: string
    tone: "default" | "danger"
    label: string
    hint: string
    Icon: typeof Info
    run: () => void
  }> = []

  // Katalog bağlantılı kalem → özellik/görsel/uygunluk detayı. Eklemeden sonra
  // da erişilebilir olmalı (usta parçayı takarken ölçüye bakıyor).
  if (ed.isPart && row.tecdocArticleId != null) {
    actions.push({
      key: "detail", tone: "default", label: "Parça detayı",
      hint: "Özellikler, görsel ve uygunluk", Icon: Info,
      run: () => onShowDetail({
        target: {
          tecdocArticleId: row.tecdocArticleId!,
          productName: row.name,
          articleNo: row.sku ?? "",
          supplierName: row.brand ?? "",
          vehicleTypeId: vehicle?.catalogVehicleTypeId ?? null,
        },
      }),
    })
  }
  if (ed.isPart && row.name.trim() !== "") {
    actions.push({
      key: "price", tone: "default", label: "Tedarikçi fiyatları",
      hint: "Tedarikçi fiyatlarını karşılaştır", Icon: Tags,
      run: () => setPriceOpen(true),
    })
  }
  if (row.source === "purchase" && orderId) {
    actions.push({
      key: "purchase", tone: "default", label: "Satın alma detayı",
      hint: "Alış fiyatı, tedarikçi, tarih ve fiş fotoğrafı", Icon: ReceiptText,
      run: () => setPurchaseOpen(true),
    })
  }
  if (onEdit) {
    actions.push({
      key: "edit", tone: "default", label: "Kalemi düzenle",
      hint: "Kalemi düzenle", Icon: PencilLine,
      run: () => onEdit(row),
    })
  }
  if (ed.editable || canDelete) {
    actions.push({
      key: "delete", tone: "danger", label: "Satırı sil",
      hint: "Satırı sil", Icon: Trash2,
      run: () => setConfirmDelete(true),
    })
  }

  const split = splitRowActions(actions)
  // İş emrinde düzenleme görünür kalmalı; diğer keşif aksiyonları menüye iner.
  const inline = menuOnly ? [] : onEdit && actions.length > 2
    ? actions.filter((action) => action.key === "edit" || action.key === "delete")
    : split.inline
  const overflow = menuOnly ? actions : onEdit && actions.length > 2
    ? actions.filter((action) => action.key !== "edit" && action.key !== "delete")
    : split.overflow
  const byKey = new Map(actions.map((a) => [a.key, a]))

  return (
    <>
      {/* Dizilim: ⋯ önce, satır-içi aksiyonlar sonra. Yıkıcı aksiyon her zaman
          listenin sonunda kurulduğu için sil ikonu HER satırda en sağdaki
          slotta durur — bazı satırda ⋯ olup bazısında olmaması kolonu
          kaydırmaz. */}
      <div className="flex items-center justify-end gap-0.5" data-pl="actions">
        {overflow.length > 0 && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size={menuOnly ? "icon" : "icon-sm"}
                aria-label={`${row.name || "Satır"} — ${menuOnly ? "işlemler" : "diğer işlemler"}`}
                className="text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <MoreHorizontal className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              {overflow.map((a, i) => {
                const action = byKey.get(a.key)!
                const prev = i > 0 ? byKey.get(overflow[i - 1].key)! : null
                return (
                  <div key={action.key}>
                    {prev && prev.tone !== action.tone && <DropdownMenuSeparator />}
                    <DropdownMenuItem
                      variant={action.tone === "danger" ? "destructive" : "default"}
                      onClick={action.run}
                    >
                      <action.Icon className="size-4" />
                      {action.label}
                    </DropdownMenuItem>
                  </div>
                )
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
        {inline.map((a) => {
          const action = byKey.get(a.key)!
          return (
            <Tooltip key={action.key}>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant={action.tone === "danger" ? "destructive-ghost" : "ghost"}
                  size="icon-sm"
                  onClick={action.run}
                  aria-label={action.hint}
                  className="text-muted-foreground"
                >
                  <action.Icon className="size-4" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{action.hint}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>

      {/* Yıkıcı aksiyon onay ister — tek tıkla silinen kalem geri alınamıyordu. */}
      <AlertDialog open={confirmDelete} onOpenChange={setConfirmDelete}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Kalem silinsin mi?</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{row.name || "Adsız kalem"}</span>
              {" "}araç kabulünden kaldırılacak ve toplamlardan düşecek. Bu işlem geri alınamaz.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => { setConfirmDelete(false); onRemove(row) }}
            >
              Sil
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Yalnız aksiyonu VARSA mount edilir; işçilik satırları için teklif
          dialogu ve istemci durumu gereksiz yere kurulmasın. */}
      {byKey.has("price") && (
        <SupplierPriceDialog
          open={priceOpen}
          onOpenChange={setPriceOpen}
          part={{ name: row.name, sku: row.sku, brand: row.brand }}
          orderId={orderId}
          orderItemId={row.id}
          quantity={row.quantity}
          procurementExists={!!row.externalProcurement}
        />
      )}

      {row.source === "purchase" && orderId && (
        <PurchaseDetailDialog
          open={purchaseOpen}
          onOpenChange={setPurchaseOpen}
          orderId={orderId}
          editable={ed.editable || !!canDelete}
          item={{
            id: row.id,
            name: row.name,
            sku: row.sku,
            brand: row.brand ?? null,
            quantity: row.quantity,
            purchasePriceKurus: row.purchasePriceKurus ?? null,
            supplierName: row.supplierName ?? null,
            purchasedAt: row.purchasedAt ?? null,
            purchasedByName: row.purchasedByName ?? null,
            purchasePhotoId: row.purchasePhotoId ?? null,
            tecdocArticleId: row.tecdocArticleId ?? null,
          }}
          vehicle={vehicle}
        />
      )}
    </>
  )
}

// TecDoc modal — yalnız part satırı VE araç TecDoc'ta eşleşmişse mount edilir
// (eşleşmemişse picker VinLinkPrompt döner; 🔍 butonu zaten disabled). Portal
// ile render olduğu için <td>/kart/composer içine yerleştirmek güvenli.
//
// `onSelectBakimx` BİLEREK verilmez: bu seçici MEVCUT satırın parçasını
// değiştiriyor ve o yol PATCH'ten geçiyor. BakımX kalemi yalnız yazma anında
// tutarlı kurulabilir (alış fiyatı + `bakimxProductId` + `partId` boşluğu, bkz.
// bakimx-item.ts); PATCH bu alanları taşımadığı için satır yarı BakımX kalırdı.
// BakımX ürünü eklemek composer'dan (yukarıdaki 🔍 / arama) yapılır.
function RowTecdocPicker({ row, ed, vehicle, onCell, onShowDetail }: {
  row: Row; ed: RowEditor; vehicle?: PickerVehicle; onCell: OnCell; onShowDetail: OnShowDetail
}) {
  if (!(ed.isPart && ed.editable && ed.linked)) return null
  return (
    <TecdocPartPicker
      vehicle={vehicle}
      hideTrigger
      open={ed.tecdocOpen}
      onOpenChange={ed.setTecdocOpen}
      initialCategoryId={row.categoryId ?? ed.filter.categoryId ?? null}
      initialCategoryName={row.category ?? ed.filter.categoryName ?? null}
      initialSupplierId={row.brandSupplierId ?? ed.filter.supplierId ?? null}
      initialSupplierName={row.brand ?? ed.filter.supplierName ?? null}
      onSelect={(sel) => {
        onCell(row, { name: sel.name, sku: sel.articleNo, brand: sel.supplierName, category: sel.categoryName || null, categoryId: sel.categoryId || null, tecdocArticleId: sel.tecdocArticleId })
        ed.setFilter({
          supplierName: sel.supplierName || undefined,
          categoryId: sel.categoryId ?? undefined,
          categoryName: sel.categoryName || undefined,
        })
        ed.setTecdocOpen(false)
      }}
      onShowDetail={(a) =>
        onShowDetail({
          target: toDetailTarget(a, vehicle),
          onSelect: () => {
            onCell(row, {
              name: a.productName,
              sku: a.articleNo,
              brand: a.supplierName,
              tecdocArticleId: a.tecdocArticleId,
            })
            ed.setTecdocOpen(false)
          },
        })
      }
    />
  )
}

// Marka/Kategori için salt-görünür gösterim (kilitli emir + katalog kilidi ortak):
// düzenlenebilir alanların gri çip/hayalet kutusu YERİNE düz metin → kullanıcı
// tıklanacak bir kutu aramaz. oneLine: masaüstü satırında kısalt, mobilde sar.
function AttrReadOnly({ value, oneLine, title }: { value: string | null; oneLine?: boolean; title?: string }) {
  if (!value) return <span className="text-[11px] text-muted-foreground">—</span>
  return (
    <span
      className={cn(
        "block text-[11px] text-muted-foreground",
        oneLine ? "truncate" : "whitespace-normal break-words",
      )}
      title={title ?? value}
    >
      {value}
    </span>
  )
}

// Marka/Kategori hücresi (masaüstü + mobil + composer ortak). Düzenlenebilirken
// katalog önerili + serbest-metin Autocomplete; kilitliyken salt-görünür etiket.
function AttrCell({ kind, row, ed, onCell, bare, oneLine, appearance, size = "compact", id }: {
  kind: "brand" | "category"; row: Row; ed: RowEditor; vehicle?: PickerVehicle; onCell: OnCell; bare?: boolean
  appearance?: InputGroupAppearance
  /** Düzenleme modalında default (#1339). */
  size?: "default" | "compact"
  id?: string
  /** Masaüstü satırı: kilitli emirde de tek satırda kalsın (uzun metin kısalır,
   *  tam hali title'da). Mobil kartta sarma korunur → tam metin görünür. */
  oneLine?: boolean
}) {
  if (!ed.isPart) return null
  const value = kind === "brand" ? row.brand : row.category

  // Salt-görünür (kilitli emir): mobilde sarar, masaüstü satırında kısalır.
  if (!ed.editable) return <AttrReadOnly value={value} oneLine={oneLine} />

  // Katalog parçasının MARKASI ve KATEGORİSİ de kimliğin parçası → düzenlenemez;
  // katalog verisi elle bozulunca satır artık gerçek parçayı temsil etmiyor.
  // Katalogdan BOŞ gelen alan (bazı kayıtlarda kategori/marka yok) düzenlenebilir
  // kalır: orada bozulacak katalog verisi yok, atölye eksiği tamamlayabilsin.
  if (ed.identityLocked && value) {
    return (
      <AttrReadOnly
        value={value}
        oneLine={oneLine}
        title={`${value} — katalogdan geldi, değiştirilemez`}
      />
    )
  }

  return (
    <PartAttributeField
      kind={kind}
      id={id}
      size={size}
      appearance={appearance}
      vehicleTypeId={ed.catalogTypeId}
      value={value ?? ""}
      disabled={row.__saving}
      onSelect={(id, name) => {
        if (kind === "brand") {
          ed.setFilter((f) => ({ ...f, supplierId: id, supplierName: name }))
          onCell(row, { brand: name })
        } else {
          ed.setFilter((f) => ({ ...f, categoryId: id, categoryName: name }))
          onCell(row, { category: name, categoryId: id })
        }
      }}
      onCommitFreeText={(v) => {
        if (kind === "brand") {
          ed.setFilter((f) => ({ ...f, supplierId: undefined, supplierName: undefined }))
          onCell(row, { brand: v })
        } else {
          ed.setFilter((f) => ({ ...f, categoryId: undefined, categoryName: undefined }))
          onCell(row, { category: v, categoryId: null })
        }
      }}
      onClear={() => {
        if (kind === "brand") {
          ed.setFilter((f) => ({ ...f, supplierId: undefined, supplierName: undefined }))
          onCell(row, { brand: null })
        } else {
          ed.setFilter((f) => ({ ...f, categoryId: undefined, categoryName: undefined }))
          onCell(row, { category: null, categoryId: null })
        }
      }}
      onOpenPicker={bare || !ed.linked ? undefined : () => ed.setTecdocOpen(true)}
      hideClear={bare}
    />
  )
}

// Satır tipine göre sol aksan şeridi rengi (ilk hücrede, mutlak-konumlu bar —
// border-collapse'tan bağımsız her zaman görünür).
const ROW_ACCENT: Record<ItemType, string> = {
  part: "bg-primary",
  labor: "bg-item-labor",
  external_labor: "bg-item-external",
}

// ── Hayalet-satır: liste hücrelerindeki form kontrolleri düz metin gibi okunur;
// satır hover / focus-within olunca kenarlık belirir, aksiyonlar görünür.
// Satır `group/field-row` taşır; kontroller `appearance="ghost"` (Input,
// InputGroup) / `ghost` (QtyStepper) ile bu grubu izler, Marka/Kategori meta
// alanları `appearance="quiet"` (masaüstü) ya da `"soft"` (mobil) alır (#952).
// Yalnız masaüstü <tr>'ye uygulanır; composer/mobil etkilenmez.
const GHOST_ROW = "group group/field-row transition-colors hover:bg-muted/40"

// ── Masaüstü satırı: gerçek <tr> (çarşaf liste) ──────────────────────────────
/**
 * Satır KDV anahtarı (BAK-53 / BAK-75). Varsayılan İŞARETSİZ: girilen tutar
 * NET'tir ve Genel Toplam'a olduğu gibi girer.
 *
 * İşaretlenince satır belgenin KDV'sine tabi olur — tutar DEĞİŞMEZ, üstüne KDV
 * biner (₺100 → Ara Toplam ₺100 + KDV ₺20 = ₺120) ve satırda "+₺20,00 KDV" notu
 * belirir. Belgede KDV oranı yoksa aynı tıkla standart %20 belgeye yazılır
 * (`ensureDocumentTax`), yoksa notta KDV yazarken toplama hiç KDV girmezdi.
 */
function VatCell({ row, ed, onCell }: { row: Row; ed: RowEditor; onCell: OnCell }) {
  const { ensureDocumentTax } = useVat()
  const label = ed.vatLiable ? "KDV ekleniyor" : "KDV eklenmiyor"
  if (!ed.editable) {
    return (
      <span className="text-xs text-muted-foreground" title={label}>
        {ed.vatLiable ? "KDV" : "—"}
      </span>
    )
  }
  return (
    <Checkbox
      checked={ed.vatLiable}
      onCheckedChange={(checked) => {
        const liable = checked === true
        if (liable) ensureDocumentTax()
        onCell(row, { includeVat: liable })
      }}
      aria-label={`${row.name || "Satır"} — ${label}`}
    />
  )
}

function DesktopPartRow({ row, orderId, locked, readOnlyFields = false, onEdit, vehicle, showAttributes = true, onCell, onRemove, flash, removing = false, onShowDetail }: {
  row: Row
  /** Yalnız iş emrinde dolu — dış alım detay modalı orderId ister. */
  orderId?: string
  locked: boolean
  readOnlyFields?: boolean
  onEdit?: (row: Row) => void
  vehicle?: PickerVehicle
  showAttributes?: boolean
  onCell: OnCell
  onRemove: (row: Row) => void
  flash?: FlashKind | null
  /** Satır silinmekte: kayarak söner (#1104). */
  removing?: boolean
  onShowDetail: OnShowDetail
}) {
  const ed = useRowEditor(row, vehicle, locked || readOnlyFields, onCell)
  const { perLine: vatPerLine } = useVat()
  const type = row.type as ItemType
  const showMeta = showAttributes && ed.isPart && (ed.editable || !!row.brand || !!row.category)

  return (
    <TableRow className={cn(GHOST_ROW, "align-middle", flash === "added" && MOTION.rowAdded, removing && MOTION.rowRemoving)}>
      {/* Tür: sol renk aksanı (mutlak bar) + tür çipi + kaynak rozeti.
          BAK-104 — dış alım detay ikonu buradan ÇIKTI: çip + rozet + ikon üçlüsü
          w-40'lık kolona sığmıyor, ikon alt satıra düşüp ad kolonundaki
          Marka/Kategori satırının üstüne biniyordu. Artık `RowActions` içinde. */}
      <TableCell className="relative py-3.5 pl-[18px]">
        <span className={cn("absolute inset-y-2 left-0 w-[3px] rounded-r-full", ROW_ACCENT[type] ?? "bg-transparent")} data-pl="accent" />
        <div className="flex min-w-0 items-center gap-1.5">
          <TypeChip type={type} />
          <SourceBadge source={row.source} />
        </div>
      </TableCell>

      {/* Parça / İşçilik: ad (hayalet, tek satır — taşarsa kırpılır) + parça
          için Marka/Kategori meta satırı */}
      <TableCell className="whitespace-normal py-3.5">
        <div className="min-w-0">
          <PartField row={row} ed={ed} onCell={onCell} appearance="ghost" oneLine readOnlyHint={readOnlyFields && !locked ? "Kalemi düzenle ile değiştirin" : undefined} />
          <RowTecdocPicker row={row} ed={ed} vehicle={vehicle} onCell={onCell} onShowDetail={onShowDetail} />
          {showMeta && (
            // Marka + Kategori HER ZAMAN tek satır: sabit genişlik yerine esneyen
            // iki eşit sütun (kolon daraldığında alt alta sarıp satırı uzatmasın).
            <div className="mt-0.5 flex items-center gap-1">
              <div className="min-w-0 flex-1"><AttrCell kind="brand" row={row} ed={ed} vehicle={vehicle} onCell={onCell} appearance="quiet" bare oneLine /></div>
              <span aria-hidden className="shrink-0 text-[11px] text-muted-foreground/40">·</span>
              <div className="min-w-0 flex-1"><AttrCell kind="category" row={row} ed={ed} vehicle={vehicle} onCell={onCell} appearance="quiet" bare oneLine /></div>
            </div>
          )}
          <DoneBadge completedAt={row.completedAt} className="mt-1.5" />
          <ProcurementBadge procurement={row.externalProcurement} />
        </div>
      </TableCell>

      {/* Miktar */}
      <TableCell className="py-3.5">
        <div className="flex justify-center">
          {ed.isPart
            ? <QuantityField row={row} editable={ed.editable} onCell={onCell} appearance="ghost" />
            : <QtyStepper row={row} editable={ed.editable} onCell={onCell} ghost />}
        </div>
      </TableCell>

      {/* Birim — ondalıklı miktar yalnız litre seçiliyken geçerlidir. */}
      <TableCell className="py-3.5">
        <div className="flex justify-center">
          <UnitField row={row} editable={ed.editable} onCell={onCell} appearance="ghost" />
        </div>
      </TableCell>

      {/* KDV — satıra KDV eklensin mi (BAK-53 / BAK-75) */}
      {vatPerLine && (
        <TableCell className="py-3.5">
          <div className="flex justify-center">
            <VatCell row={row} ed={ed} onCell={onCell} />
          </div>
        </TableCell>
      )}

      {/* Birim Fiyat (net) + tick açıkken altında "+₺X KDV" notu */}
      <TableCell className="py-3.5">
        <div className="flex justify-end">
          <PriceCell row={row} ed={ed} wide appearance="ghost" />
        </div>
      </TableCell>

      {/* Toplam (vurgulu, KDV DAHİL) + otosave onayı — tutar tek satırda kalır */}
      <TableCell className="py-3.5 whitespace-nowrap">
        <div className="flex items-center justify-end gap-1.5">
          <RowFlash kind={flash} iconOnly />
          <TotalField lineTotal={ed.grossLineTotal} strong vatIncluded={ed.vatKurus != null && ed.vatKurus > 0} />
        </div>
      </TableCell>

      {/* Satır aksiyonları — tek grup, en çok iki dokunma hedefi (BAK-104).
          Artık hover'da belirmiyor: grup ad hücresinden buraya taşınan
          detay/fiyat aksiyonlarını da taşıyor, gizli kalırsa bulunamazlar. */}
      <TableCell className="py-3.5">
        <RowActions
          row={row}
          ed={ed}
          orderId={orderId}
          vehicle={vehicle}
          onRemove={onRemove}
          onShowDetail={onShowDetail}
          onEdit={onEdit}
          canDelete={!locked && readOnlyFields}
        />
      </TableCell>
    </TableRow>
  )
}

// ── Kompakt satır: iki satır (#968) ──────────────────────────────────────────
/**
 * İş emri sayfasının dar kapsayıcı satırı. Kart ~200px tutuyordu (7 kalem
 * ~1.400px); burada satır 1: ad (en çok 2 satır) + KDV dahil tutar, satır 2:
 * tür hapı · "adet × birim fiyat" (ya da "Fiyat girilmedi") · rozetler. Tüm
 * aksiyonlar tek ⋯ menüsünde; düzenleme mevcut "Kalemi düzenle" diyaloğudur.
 * Tutar `ed.grossLineTotal` — masaüstü tablonun Toplam hücresiyle aynı kaynak.
 * Alanlar hep salt okunur: iş emrinde satır diyalogdan düzenlenir.
 */
function CompactPartRow({ row, orderId, locked, readOnlyFields = false, onEdit, vehicle, onCell, onRemove, flash, removing = false, onShowDetail }: {
  row: Row
  orderId?: string
  locked: boolean
  readOnlyFields?: boolean
  onEdit?: (row: Row) => void
  vehicle?: PickerVehicle
  onCell: OnCell
  onRemove: (row: Row) => void
  flash?: FlashKind | null
  /** Satır silinmekte: kayarak söner (#1104). */
  removing?: boolean
  onShowDetail: OnShowDetail
}) {
  const ed = useRowEditor(row, vehicle, locked || readOnlyFields, onCell)
  const type = row.type as ItemType
  const detailText = compactRowDetail(row)

  return (
    <div className={cn("relative flex items-start gap-1 py-3 pl-3.5 pr-1.5", flash === "added" && MOTION.rowAdded, removing && MOTION.rowRemoving)} data-pl="card" data-compact="">
      <span className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full", ROW_ACCENT[type] ?? "bg-transparent")} data-pl="accent" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 line-clamp-2 break-words text-[15px] font-medium leading-5 text-foreground" data-pl="name">
            {row.sku && <span className="mr-1.5 font-mono text-[11px] font-normal text-muted-foreground">{row.sku}</span>}
            {row.name}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            <RowFlash kind={flash} iconOnly />
            <TotalField lineTotal={ed.grossLineTotal} strong vatIncluded={ed.vatKurus != null && ed.vatKurus > 0} />
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1" data-pl="head">
          <TypeChip type={type} />
          <span className={cn("text-[13px] leading-[18px] tabular-nums", detailText === PRICE_NOT_ENTERED ? "text-warning-strong" : "text-muted-foreground")}>
            {detailText}
          </span>
          <SourceBadge source={row.source} />
        </div>
        <DoneBadge completedAt={row.completedAt} />
        <ProcurementBadge procurement={row.externalProcurement} />
      </div>
      <RowActions
        row={row}
        ed={ed}
        orderId={orderId}
        vehicle={vehicle}
        onRemove={onRemove}
        onShowDetail={onShowDetail}
        onEdit={onEdit}
        canDelete={!locked && readOnlyFields}
        menuOnly
      />
    </div>
  )
}

// ── Mobil satırı: kart (çarşaf liste) ────────────────────────────────────────
function MobilePartRow({ row, orderId, locked, readOnlyFields = false, onEdit, vehicle, showAttributes = true, onCell, onRemove, flash, removing = false, onShowDetail }: {
  row: Row
  /** Yalnız iş emrinde dolu — dış alım detay modalı orderId ister. */
  orderId?: string
  locked: boolean
  readOnlyFields?: boolean
  onEdit?: (row: Row) => void
  vehicle?: PickerVehicle
  showAttributes?: boolean
  onCell: OnCell
  onRemove: (row: Row) => void
  flash?: FlashKind | null
  /** Satır silinmekte: kayarak söner (#1104). */
  removing?: boolean
  onShowDetail: OnShowDetail
}) {
  const ed = useRowEditor(row, vehicle, locked || readOnlyFields, onCell)
  const { perLine: vatPerLine } = useVat()
  const type = row.type as ItemType
  const showMeta = showAttributes && ed.isPart && (ed.editable || !!row.brand || !!row.category)

  return (
    <div className={cn("relative overflow-hidden rounded-md border border-border bg-card p-2.5 pl-3.5 shadow-sm", removing && MOTION.rowRemoving)} data-pl="card">
      {/* Yeni eklenen kart: parlama kartın kendi zeminine değil üst katmana
          uygulanır — `item-done` saydama söner, kart zemininde sonda beyaza
          sıçrardı (#1104). */}
      {flash === "added" && <span aria-hidden className={cn("pointer-events-none absolute inset-0", MOTION.rowAdded)} />}
      {/* Sol tür aksanı */}
      <span className={cn("absolute inset-y-3 left-0 w-[3px] rounded-r-full", ROW_ACCENT[type] ?? "bg-transparent")} data-pl="accent" />

      {/* Başlık: tür çipi + kaynak rozeti · satır aksiyonları (tek grup) */}
      <div className="flex min-w-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5" data-pl="head">
          <TypeChip type={type} />
          <SourceBadge source={row.source} />
          <RowFlash kind={flash} />
        </div>
        <RowActions
          row={row}
          ed={ed}
          orderId={orderId}
          vehicle={vehicle}
          onRemove={onRemove}
          onShowDetail={onShowDetail}
          onEdit={onEdit}
          canDelete={!locked && readOnlyFields}
        />
      </div>

      {/* Parça / İşçilik adı (öne çıkan) — hayalet: kenarlıksız, odakta belirir */}
      <div className="mt-1.5">
        <PartField row={row} ed={ed} onCell={onCell} appearance="inline" readOnlyHint={readOnlyFields && !locked ? "Kalemi düzenle ile değiştirin" : undefined} />
        <RowTecdocPicker row={row} ed={ed} vehicle={vehicle} onCell={onCell} onShowDetail={onShowDetail} />
        <DoneBadge completedAt={row.completedAt} className="mt-1" />
        <ProcurementBadge procurement={row.externalProcurement} />
      </div>

      {/* Marka / Kategori — kompakt gri çipler (etiketsiz), yalnız parça */}
      {showMeta && (
        <div className="mt-1 flex flex-wrap gap-1.5">
          <div className="min-w-[7rem] flex-1"><AttrCell kind="brand" row={row} ed={ed} vehicle={vehicle} onCell={onCell} appearance="soft" bare /></div>
          <div className="min-w-[7rem] flex-1"><AttrCell kind="category" row={row} ed={ed} vehicle={vehicle} onCell={onCell} appearance="soft" bare /></div>
        </div>
      )}

      {/* Mobil finans bloğu: üç ana giriş aynı hizada ve görünür. Her alanın
          etiketi üstünde olduğu için rakamın anlamı kart genişliğinden bağımsız;
          sabit ilk iki kolon + esnek fiyat kolonu 360px ekranda taşmaz. */}
      <div className="mt-2 border-t border-border pt-2" data-pl="finance">
        {/* İşçilik satırında miktar adımlayıcısı (~82px) 4rem'e sığmıyor, BİRİM
            "—"nin üstüne taşıyordu: o kolon içeriği kadar açılır (#888). */}
        <div className={cn("grid items-start gap-1.5", ed.isPart ? "grid-cols-[4rem_minmax(0,1fr)_6.5rem]" : "grid-cols-[auto_minmax(0,1fr)_6.5rem]")}>
          <div className="min-w-0 space-y-1">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground" data-pl="label">Miktar</span>
            {ed.isPart
              ? <QuantityField row={row} editable={ed.editable} onCell={onCell} fill />
              : <QtyStepper row={row} editable={ed.editable} onCell={onCell} />}
          </div>
          <div className="min-w-0 space-y-1">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground" data-pl="label">Birim</span>
            <UnitField row={row} editable={ed.editable} onCell={onCell} fill />
          </div>
          <div className="min-w-0 space-y-1">
            <span className="block text-[10px] font-medium uppercase tracking-wide text-muted-foreground" data-pl="label">Fiyat</span>
            <PriceField row={row} ed={ed} fill />
            <PurchaseCostHint row={row} ed={ed} />
          </div>
        </div>

        <div className="mt-2 flex min-h-7 items-center justify-between gap-2 border-t border-border/60 pt-2" data-pl="total">
          {vatPerLine ? (
            <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <VatCell row={row} ed={ed} onCell={onCell} />
              KDV ekle
            </label>
          ) : <span />}
          <div className="flex min-w-0 items-center gap-3">
            <span className="shrink-0 text-xs font-medium text-muted-foreground">Toplam</span>
            <div className="flex min-w-0 flex-col items-end gap-0.5">
            {/* `vatIncluded` VERİLMEZ: hemen altındaki VatHint zaten tutarıyla
                birlikte "₺X KDV dahil" yazıyor, ikisi birden "KDV dahil"i
                üst üste iki kez tekrar ediyordu. */}
              <TotalField lineTotal={ed.grossLineTotal} strong />
              {ed.vatKurus != null && ed.vatKurus > 0 && <VatHint vatKurus={ed.vatKurus} included />}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

// ── "Kalemi düzenle" modalının gövdesi (#1339) ───────────────────────────────
/**
 * e-santral form yüzeyi: tek düz yüzey, etiketli alanlar, telefonda 44 / masaüstünde
 * 36px kontrol. Önceden modal liste kartını (MobilePartRow) çiziyordu: kart içinde
 * kart, tür aksan şeridi, büyük harfli mikro etiketler ve dar kolonlar.
 *
 * Parça kaleminde "Başka parça ara" önerisi (TecDoc kataloğu / stok / BakımX /
 * GetirBakım) kalemin KİMLİĞİNİ yalnız taslakta değiştirir (`__replaced`): Kaydet
 * uygular (sunucu eski stok kartını iade edip yenisini ayırır), İptal atar. Dış
 * alım kaleminde arama kapalıdır — alış faturası/tedarikçisi o parçaya aittir.
 * Teknisyenin tamamladığı kalem de değiştirilebilir; `completedAt` korunur.
 */
const EDIT_FIELDS_SLOT = "edit-item-fields"
// Varsayılan 5px yatay boşluk listeyi girdiden dar yapar (#888 tam genişlik).
const EDIT_SEARCH_COLLISION_PADDING = { top: 5, bottom: 5, left: 0, right: 0 }

function EditItemFields({ row, vehicle, showAttributes = true, onCell, onShowDetail, hasOrder, canProcure }: {
  row: Row
  vehicle?: PickerVehicle
  showAttributes?: boolean
  onCell: OnCell
  onShowDetail: OnShowDetail
  /** "Parça nereden gelecek?" (#1359): Parça ekle formuna verilenle aynı bağlam. */
  hasOrder: boolean
  canProcure: boolean
}) {
  const ed = useRowEditor(row, vehicle, false, onCell)
  const { perLine: vatPerLine } = useVat()
  const type = row.type as ItemType
  const baseId = useId()
  const ids = {
    name: `${baseId}-name`,
    brand: `${baseId}-brand`,
    category: `${baseId}-category`,
    quantity: `${baseId}-quantity`,
    unit: `${baseId}-unit`,
    price: `${baseId}-price`,
    cost: `${baseId}-cost`,
    attrHint: `${baseId}-attr-hint`,
    nameHint: `${baseId}-name-hint`,
  }
  // Yalnız parça kalemi aranır; dış alım kaleminde nedeni tek satırda söylenir.
  const replace = ed.isPart
    ? canReplaceItemIdentity({ type: row.type, source: row.source, hasExternalProcurement: row.externalProcurement != null })
    : null
  const [searchOpen, setSearchOpen] = useState(false)
  // Son seçim: sayaç fiyat taslağını yeni parçaya tazeler; stok adedi ipucu besler.
  const [pick, setPick] = useState<{ count: number; stockQty: number | null }>({ count: 0, stockQty: null })
  // #157 — araca bağlı olmayan kendi stok kartı seçilmeden önce onay.
  const [stockConfirm, setStockConfirm] = useState<StockPartLite | null>(null)
  // #1359 — GetirBakım ürünü seçilince Parça ekle'deki kaynak sorusu; vazgeçilirse taslak aynen kalır.
  const [sourcePick, setSourcePick] = useState<{ product: GetirbakimProduct; stockPart: StockPartLite | null } | null>(null)
  const replaced = row.__replaced === true
  // BakımX/GetirBakım kaleminde ad/kod/marka sunucuda ürün kaydından yazılır.
  const nameLocked = replaced && (row.source === "bakimx" || row.source === "getirbakim")
  const stockShort = pick.stockQty != null && pick.stockQty < row.quantity

  function applyPick(fill: PartFill, getirbakimChoice?: GetirbakimSourceChoice) {
    const { identity } = fill
    const source: ReplacementSource = identity.kind === "stock" ? "manual" : identity.kind
    // Stok bağlı ya da bölünemez birimde miktar tam sayı olmalı (sunucu kuralı).
    const integerOnly = identity.partId != null || !isDivisibleOrderItemUnit(fill.unit)
    onCell(row, {
      name: fill.name,
      sku: fill.sku || null,
      brand: fill.brand || null,
      unit: fill.unit,
      ...(integerOnly && !Number.isInteger(row.quantity) ? { quantity: Math.max(1, Math.round(row.quantity)) } : {}),
      ...(fill.unitPriceKurus != null ? { unitPrice: fill.unitPriceKurus } : {}),
      category: identity.category,
      categoryId: identity.categoryId,
      tecdocArticleId: identity.tecdocArticleId,
      bakimxProductId: identity.bakimxProductId,
      getirbakimProductId: identity.getirbakimProductId,
      purchasePriceKurus: identity.purchasePriceKurus,
      brandSupplierId: null,
      __partId: identity.partId,
      hasStockLink: identity.partId != null,
      source,
      __replaced: true,
      __getirbakimChoice: getirbakimChoice,
    })
    setPick((prev) => ({ count: prev.count + 1, stockQty: fill.stockQty }))
    setSearchOpen(false)
  }

  return (
    <div className="space-y-3" data-slot={EDIT_FIELDS_SLOT}>
      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1">
        <TypeChip type={type} />
        <SourceBadge source={row.source} />
        <DoneBadge completedAt={row.completedAt} />
      </div>
      <ProcurementBadge procurement={row.externalProcurement} />

      {replace?.ok ? (
        <Collapsible open={searchOpen} onOpenChange={setSearchOpen}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="outline" size="row" className="w-full justify-between">
              <span className="flex items-center gap-2">
                <Search className="size-4" />
                Başka parça ara
              </span>
              <ChevronDown className={cn("size-4 transition-transform", searchOpen && "rotate-180")} />
            </Button>
          </CollapsibleTrigger>
          {/* Kapalıyken söküldüğü için arama ve araç parça önbelleği yalnız açılınca çalışır. */}
          <CollapsibleContent className="pt-2">
            <EditItemSearch
              vehicle={vehicle}
              onPick={applyPick}
              onStockPick={setStockConfirm}
              onGetirbakimPick={(product, stockPart) => setSourcePick({ product, stockPart })}
              onShowDetail={onShowDetail}
            />
          </CollapsibleContent>
        </Collapsible>
      ) : replace ? (
        <p className="text-xs text-muted-foreground">{replace.reason}</p>
      ) : null}

      <div className="space-y-1.5">
        <Label htmlFor={ids.name}>{ed.isPart ? "Parça tanımı" : "Açıklama"}</Label>
        {!ed.isPart ? (
          <Input
            id={ids.name}
            value={row.name}
            onChange={(event) => onCell(row, { name: event.target.value })}
            placeholder="İşçilik adı"
          />
        ) : nameLocked ? (
          <Input id={ids.name} value={row.name} readOnly aria-describedby={ids.nameHint} />
        ) : (
          <PartNameField row={row} onCell={onCell} size="default" id={ids.name} />
        )}
        {replaced && (
          <p id={ids.nameHint} className="text-xs text-muted-foreground-strong">
            {"Kaydet'e basınca parça değişecek"}
            {pick.stockQty != null && (
              <>
                {" · "}
                <span className={stockShort ? "font-medium text-warning-strong" : undefined}>
                  Stokta: {pick.stockQty}
                  {stockShort && " (yetersiz)"}
                </span>
              </>
            )}
            {nameLocked && " · ad katalog kaydından gelir"}
          </p>
        )}
      </div>

      {ed.isPart && showAttributes && (
        <div className="space-y-1.5">
          <div className="grid grid-cols-2 gap-2">
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={ids.brand}>Marka</Label>
              <EditAttrField kind="brand" row={row} ed={ed} onCell={onCell} id={ids.brand} hintId={ids.attrHint} />
            </div>
            <div className="min-w-0 space-y-1.5">
              <Label htmlFor={ids.category}>Kategori</Label>
              <EditAttrField kind="category" row={row} ed={ed} onCell={onCell} id={ids.category} hintId={ids.attrHint} />
            </div>
          </div>
          {ed.identityLocked && (row.brand || row.category) && (
            <p id={ids.attrHint} className="text-xs text-muted-foreground">
              Katalogdan gelen marka ve kategori değiştirilemez.
            </p>
          )}
        </div>
      )}

      {/* Telefonda parça satırı Miktar + Birim, altında tam genişlikte Birim fiyat
          (390 px'te üç sütun ~100 px'e iner ve "₺12.345,00" kırpılır). */}
      <div className={cn("grid items-start gap-2", ed.isPart ? "grid-cols-2 sm:grid-cols-3" : "grid-cols-2")}>
        <div className="min-w-0 space-y-1.5">
          {ed.isPart ? (
            <>
              <Label htmlFor={ids.quantity}>Miktar</Label>
              <QuantityField row={row} editable onCell={onCell} fill size="default" id={ids.quantity} />
            </>
          ) : (
            <>
              <Label id={ids.quantity}>Miktar</Label>
              <div role="group" aria-labelledby={ids.quantity}>
                <QtyStepper row={row} editable onCell={onCell} size="default" />
              </div>
            </>
          )}
        </div>
        {ed.isPart && (
          <div className="min-w-0 space-y-1.5">
            <Label htmlFor={ids.unit}>Birim</Label>
            <UnitField row={row} editable onCell={onCell} fill size="default" id={ids.unit} />
          </div>
        )}
        <div className={cn("min-w-0 space-y-1.5", ed.isPart && "col-span-2 sm:col-span-1")}>
          <Label htmlFor={ids.price}>Birim fiyat</Label>
          {/* Seçim ya da dış işçilik alışı satış fiyatını değiştirince taslak tazelenir. */}
          <ModalPriceField
            key={`${pick.count}:${row.purchasePriceKurus ?? ""}`}
            row={row}
            onCell={onCell}
            id={ids.price}
          />
          <PurchaseCostHint row={row} ed={ed} />
        </div>
      </div>

      {type === "external_labor" && (
        <div className="space-y-1.5">
          <Label htmlFor={ids.cost}>Alış fiyatı</Label>
          <CostPriceInput id={ids.cost} row={row} onCell={onCell} size="default" />
          <p className="text-xs text-muted-foreground">Dışarıya ödenen tutar, KDV hariç. Müşteri görmez.</p>
        </div>
      )}

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        {vatPerLine ? (
          <Label className="font-normal">
            <VatCell row={row} ed={ed} onCell={onCell} />
            KDV ekle
          </Label>
        ) : <span />}
        <div className="flex min-w-0 items-center gap-3">
          <span className="shrink-0 text-sm text-muted-foreground">Toplam</span>
          <div className="flex min-w-0 flex-col items-end gap-0.5">
            <TotalField lineTotal={ed.grossLineTotal} strong />
            {ed.vatKurus != null && ed.vatKurus > 0 && <VatHint vatKurus={ed.vatKurus} included />}
          </div>
        </div>
      </div>

      <AlertDialog open={stockConfirm != null} onOpenChange={(open) => { if (!open) setStockConfirm(null) }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Bu parça bu araca bağlı değil</AlertDialogTitle>
            <AlertDialogDescription>
              <span className="font-medium text-foreground">{stockConfirm?.name}</span> kendi stok
              kartlarınızdan geliyor; aracın katalog listesinde yer almıyor. Uygun olduğundan emin
              misiniz?
              {stockConfirm != null && (
                <span className="mt-2 block">
                  Mevcut stok: {stockConfirm.stockQty} {stockConfirm.unit}
                  {stockConfirm.stockQty <= 0 && " — stok yok, kaydetme reddedilebilir."}
                </span>
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Vazgeç</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const part = stockConfirm
                setStockConfirm(null)
                if (part) applyPick(fillFromStock(part))
              }}
            >
              Yine de seç
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* #1359 — Parça ekle'deki "Parça nereden gelecek?" penceresinin AYNISI. Dış
          alım seçeneği yok (`replacing`): mevcut kalem dış alıma çevrilemez (#1339). */}
      {sourcePick && (
        <GetirbakimSourceDialog
          surface="dialog"
          product={sourcePick.product}
          stockPart={sourcePick.stockPart}
          canStock
          canPurchase={canProcure}
          hasOrder={hasOrder}
          replacing
          onClose={() => setSourcePick(null)}
          onChoose={(choice, stockPart) => {
            const step = getirbakimReplacementStep(choice, sourcePick.product, stockPart)
            setSourcePick(null)
            if (step?.kind === "confirm_stock") setStockConfirm(step.part)
            else if (step?.kind === "fill") applyPick(step.fill, step.choice)
          }}
        />
      )}
    </div>
  )
}

/**
 * "Başka parça ara" girdisi — Collapsible açıkken bağlanır: araç parça önbelleği
 * dolumu (`useVehiclePartsPrefetch`) modal her açıldığında değil, yalnız arama
 * açılınca tetiklenir. GetirBakım ürünü Parça ekle'deki gibi önce "Parça nereden
 * gelecek?" sorusunu açar (#1359).
 */
function EditItemSearch({ vehicle, onPick, onStockPick, onGetirbakimPick, onShowDetail }: {
  vehicle?: PickerVehicle
  onPick: (fill: PartFill) => void
  onStockPick: (part: StockPartLite) => void
  onGetirbakimPick: (product: GetirbakimProduct, stockPart: StockPartLite | null) => void
  onShowDetail: OnShowDetail
}) {
  const [text, setText] = useState("")
  // Parça kataloğu kapalıysa TecDoc kimliği uçlara verilmez (#853).
  const tecdocTypeId = useTecdocTypeId(vehicle?.catalogVehicleTypeId)
  const { refreshSignal, handleResultsCount } = useVehiclePartsPrefetch(tecdocTypeId != null, vehicle?.id)
  // Liste alan sarmalayıcısının (EditItemFields) içinde kalsın: altbilgideki
  // İptal/Kaydet'i örtmesin, girdiyle aynı genişlikte dursun (#1361).
  const [boundary, setBoundary] = useState<Element | null>(null)
  const anchorRef = useCallback((el: HTMLDivElement | null) => {
    setBoundary(el?.closest(`[data-slot=${EDIT_FIELDS_SLOT}]`) ?? null)
  }, [])
  return (
    <div ref={anchorRef}>
    <PartSearchInput
      value={text}
      sku={null}
      vehicleTypeId={tecdocTypeId}
      placeholder="Parça no, adı, marka veya OEM ara…"
      plain
      collisionBoundary={boundary}
      collisionPadding={EDIT_SEARCH_COLLISION_PADDING}
      stayBelow
      onNameChange={setText}
      onSelectArticle={(article) => onPick(fillFromCatalogArticle(article))}
      onSelectStockPart={onStockPick}
      onSelectBakimxProduct={(product) => onPick(fillFromBakimx(product))}
      askGetirbakimSource
      onSelectGetirbakimProduct={onGetirbakimPick}
      onShowDetail={(article) =>
        onShowDetail({
          target: toDetailTarget(article, vehicle),
          onSelect: () => onPick(fillFromCatalogArticle(article)),
        })
      }
      onClear={() => setText("")}
      showClear={!!text}
      refreshSignal={refreshSignal}
      onResultsCount={handleResultsCount}
    />
    </div>
  )
}

/**
 * Modalda Marka / Kategori: katalog kimliğinin parçası olan dolu değer salt-okunur
 * alan olarak görünür (liste satırındaki küçük metin yerine), boşsa ya da serbest
 * kalemde öneri + serbest metin alanı (`AttrCell`).
 */
function EditAttrField({ kind, row, ed, onCell, id, hintId }: {
  kind: "brand" | "category"; row: Row; ed: RowEditor; onCell: OnCell; id: string; hintId: string
}) {
  const value = kind === "brand" ? row.brand : row.category
  if (ed.identityLocked && value) {
    // Neden salt-okunur olduğu alanın altındaki görünür notta yazar (hintId).
    return <Input id={id} value={value} readOnly aria-describedby={hintId} />
  }
  return <AttrCell kind={kind} row={row} ed={ed} onCell={onCell} bare size="default" id={id} />
}
