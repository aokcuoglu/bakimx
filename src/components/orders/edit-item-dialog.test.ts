import { describe, expect, test } from "bun:test"
import { readFileSync } from "node:fs"
import { join } from "node:path"

/**
 * #1339 — "Kalemi düzenle" modalı.
 *
 * Modal önceden liste kartını (`MobilePartRow`) yeniden kullanıyordu: kart
 * içinde kart, sol aksan şeridi, büyük harfli mikro etiketler ve dar alanlar;
 * parça araması da hiç bağlı değildi. Gövde artık düz bir e-santral form
 * yüzeyi (`EditItemFields`) ve "Başka parça ara" katalog/stok/BakımX/GetirBakım
 * önerilerini açar. Seçim kalemin kimliğini Kaydet'e kadar yalnız taslakta
 * değiştirir; Kaydet kimliği (kaynak + bağlar) tek pakette sunucuya yollar.
 *
 * Davranış tarayıcıda doğrulanır; bu tarama yalnız görünür sözleşmenin ve
 * kaydetme yolunun sessizce eskiye dönmesini engeller.
 */
const GRID = readFileSync(join(import.meta.dir, "parts-labor-grid.tsx"), "utf8")

function sliceFrom(marker: string, end?: string): string {
  const start = GRID.indexOf(marker)
  expect(start).toBeGreaterThan(-1)
  if (!end) return GRID.slice(start)
  const stop = GRID.indexOf(end, start + marker.length)
  expect(stop).toBeGreaterThan(start)
  return GRID.slice(start, stop)
}

const DIALOG = sliceFrom("<DialogTitle>Kalemi düzenle</DialogTitle>", "</Dialog>")
const FIELDS = sliceFrom("function EditItemFields(", "\nfunction EditItemSearch(")
const SEARCH = sliceFrom("function EditItemSearch(", "\nfunction EditAttrField(")
const ATTR = sliceFrom("function EditAttrField(")
const SAVE = sliceFrom("const replaced = draft.__replaced === true", "} catch (err)")

describe("Kalemi düzenle modalı (#1339)", () => {
  test("gövde düz form alanlarıdır — liste kartı yeniden kullanılmaz", () => {
    expect(DIALOG).toContain("<EditItemFields")
    expect(DIALOG).not.toContain("<MobilePartRow")
  })

  test("modal parça aramasını içerir", () => {
    expect(FIELDS).toContain("<EditItemSearch")
    expect(SEARCH).toContain("<PartSearchInput")
    for (const handler of ["onSelectArticle=", "onSelectStockPart=", "onSelectBakimxProduct=", "onSelectGetirbakimProduct="]) {
      expect(SEARCH).toContain(handler)
    }
  })

  test("dış alım ve parça olmayan kalemde arama kapalıdır", () => {
    expect(FIELDS).toContain("canReplaceItemIdentity(")
  })

  test("kart içinde kart, aksan şeridi ve büyük harfli etiket yok", () => {
    for (const body of [FIELDS, SEARCH, ATTR]) {
      expect(body).not.toContain('data-pl="accent"')
      expect(body).not.toContain("uppercase")
      expect(body).not.toContain("ROW_ACCENT")
    }
  })

  test("salt-okunur alanın nedeni görünür notta yazar — title ipucu yok", () => {
    for (const body of [FIELDS, ATTR]) expect(body).not.toContain("title=")
    expect(FIELDS).toContain("Katalogdan gelen marka ve kategori değiştirilemez.")
  })

  test("alanlar etiketlidir", () => {
    for (const label of ["Parça tanımı", "Miktar", "Birim fiyat"]) {
      expect(FIELDS).toContain(label)
    }
    expect(FIELDS).toContain("htmlFor=")
  })

  test("GetirBakım seçimi Parça ekle'deki kaynak sorusunu açar (#1359)", () => {
    // Pencere çatallanmaz: Parça ekle'deki paylaşılan bileşen, dış alım yolu kapalı.
    // Prop'un kendisi aranır (yorumlar atılarak): yorumdaki "replacing" sözcüğü testi geçirmesin.
    const fieldsCode = FIELDS.replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "")
    expect(fieldsCode).toMatch(/<GetirbakimSourceDialog\b[^>]*?\sreplacing(?=[\s/>])/)
    expect(FIELDS).toContain("getirbakimReplacementStep(")
    expect(SEARCH).toContain("askGetirbakimSource")
    // Ürün doğrudan kaleme yazılmaz; önce kaynak sorulur.
    expect(SEARCH).not.toContain("fillFromGetirbakim(")
    // Vazgeç taslağa dokunmaz: yalnız pencereyi kapatır.
    expect(FIELDS).toContain("onClose={() => setSourcePick(null)}")
  })

  test("düzenlemede 'GetirBakım'dan sipariş et' Kaydet'ten sonra Tedarikçi fiyatlarını açar (#1359)", () => {
    expect(SAVE).toContain("draft.__getirbakimChoice")
    expect(SAVE).toContain("shouldOpenSupplierPricesAfterAdd(")
    expect(SAVE).toContain("setSupplierFollowUp(")
  })

  test("Kaydet değiştirilen parçanın kimliğini (kaynak + bağlar) yollar", () => {
    expect(SAVE).toContain('fd.set("source"')
    expect(SAVE).toContain('fd.set("partId"')
    expect(SAVE).toContain('fd.set("bakimxProductId"')
    expect(SAVE).toContain('fd.set("getirbakimProductId"')
    // Satış fiyatı değişmemiş olsa da gider: gönderilmezse sunucu BakımX/
    // GetirBakım ürününün ön-fiyatını (alış maliyeti) yazardı.
    expect(SAVE).toContain('if (draft.unitPrice != null) fd.set("unitPrice", String(draft.unitPrice))')
    // Kimlik değişmediyse ama seçim yapıldıysa da kaydetme atlanmamalı.
    expect(GRID).toContain("if (changed.length === 0 && !replaced) return true")
  })

  test("Tedarikçi fiyatları yalnız başarılı kayıttan SONRA ve yalnız alım yetkisiyle açılır (#1359)", () => {
    const failure = SAVE.indexOf("if (!data.success)")
    const followUp = SAVE.indexOf("setSupplierFollowUp(")
    const success = SAVE.indexOf("flashRow(draft.id")
    expect(failure).toBeGreaterThan(-1)
    // Sunucu reddi `return false` ile çıkar; takip penceresi ondan sonra, başarı yolunda.
    expect(SAVE.slice(failure, followUp)).toContain("return false")
    expect(followUp).toBeGreaterThan(success)
    // Kapı: eklemedeki aynı kural + alım yetkisi (`purchase`) — yetkisiz kullanıcıda açılmaz.
    expect(SAVE).toContain("canProcure: purchase != null")
    expect(SAVE).toContain("hasOrder: true")
    // Seçim yalnız kimlik değişince taşınır; kayıttan sonra taslaktan temizlenir.
    expect(SAVE).toContain("replaced ? draft.__getirbakimChoice : undefined")
    expect(SAVE).toContain("__getirbakimChoice: undefined")
    // Pencereye gelen yetki bayrağı da aynı kaynaktan (`purchase`) türer.
    expect(GRID).toContain("canProcure={purchase != null && orderId != null}")
  })

  test("stok / BakımX / katalog seçimi kaynak sorusu OLMADAN doğrudan değiştirir (#1359)", () => {
    // Yalnız GetirBakım ürünü `setSourcePick`i çağırır; diğerleri eski yolda.
    expect(SEARCH).toContain("onSelectArticle={(article) => onPick(fillFromCatalogArticle(article))}")
    expect(SEARCH).toContain("onSelectStockPart={onStockPick}")
    expect(SEARCH).toContain("onSelectBakimxProduct={(product) => onPick(fillFromBakimx(product))}")
    expect(SEARCH).toContain("onSelectGetirbakimProduct={onGetirbakimPick}")
    expect(SEARCH).not.toContain("setSourcePick")
    expect(FIELDS.split("setSourcePick({").length - 1).toBe(1)
    expect(FIELDS).toContain("setStockConfirm") // stok yolu kendi (#157) onayında kalır
  })

  test("Parça ekle'deki kaynak penceresi `replacing` almaz: üç seçenek, 'ekle' metni (#1359)", () => {
    const addForm = readFileSync(join(import.meta.dir, "../parts/part-add-form.tsx"), "utf8")
    const dialog = addForm.slice(addForm.indexOf("<GetirbakimSourceDialog"))
    expect(dialog.slice(0, dialog.indexOf("/>"))).not.toContain("replacing")
  })
})

describe("#1361 — öneri listesi altbilgiyi örtmez", () => {
  const SEARCH = sliceFrom("function EditItemSearch(", "\n/**\n * Modalda Marka")
  test("EditItemSearch listeyi alan sarmalayıcısına bağlar", () => {
    expect(SEARCH).toContain("collisionBoundary={boundary}")
    expect(SEARCH).toContain("collisionPadding={EDIT_SEARCH_COLLISION_PADDING}")
    expect(SEARCH).toContain("stayBelow")
    expect(SEARCH).toContain("closest(`[data-slot=${EDIT_FIELDS_SLOT}]`)")
  })
  test("alan sarmalayıcısı aynı slot sabitini taşır", () => {
    expect(FIELDS).toContain("data-slot={EDIT_FIELDS_SLOT}")
  })
})
