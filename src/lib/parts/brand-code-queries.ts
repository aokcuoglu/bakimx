import { prisma } from "@/lib/db"
import { stockBrandCodeQuery } from "@/lib/parts/brand-code-sql"
import { getWorkshopBrands } from "@/lib/parts/queries"
import { findBakimxProductsByBrandAndCode, listBakimxBrandOptions } from "@/lib/parts/bakimx-catalog"
import { findCachedArticlesByBrandAndCode, getVehicleBrands } from "@/lib/tecdoc/catalog"
import {
  mergeBrandOptions,
  pickCodeMatch,
  type PartBrandOption,
  type PartCodeLookupResult,
} from "@/lib/parts/brand-code-lookup"

/**
 * Marka → Stok kodu aramasının SUNUCU tarafı (#1148). Çekirdek mantık
 * `brand-code-lookup.ts`te; burası yalnız kaynakları okur.
 *
 * Hangi kaynağın okunacağını ÇAĞIRAN karar verir (`sources`): plan özelliği kapalı
 * kaynak hiçbir şey katmaz — kapalı özelliğin verisini bu uçtan sızdırmak yok.
 * Stok kartları HER ZAMAN `workshopId` + `isActive` ile okunur; `workshopId`
 * oturumdan gelir, istemciden değil. TecDoc yalnız araç kataloğa bağlıysa
 * (`vehicleTypeId`) ve yalnız önbellekten okunur — sağlayıcı çağrısı/kota yok.
 */
export interface PartLookupScope {
  workshopId: string
  sources: { stock: boolean; bakimx: boolean; catalog: boolean }
  vehicleTypeId: number | null
}

export async function listPartBrandOptions(scope: PartLookupScope): Promise<PartBrandOption[]> {
  const [stock, bakimx, catalog] = await Promise.all([
    scope.sources.stock ? getWorkshopBrands(scope.workshopId) : Promise.resolve([]),
    scope.sources.bakimx ? listBakimxBrandOptions(scope.vehicleTypeId) : Promise.resolve([]),
    scope.sources.catalog && scope.vehicleTypeId != null
      ? getVehicleBrands(scope.vehicleTypeId)
      : Promise.resolve([]),
  ])
  return mergeBrandOptions([
    { source: "stock", brands: stock.map((name) => ({ name })) },
    { source: "bakimx", brands: bakimx.map((b) => ({ name: b.name, bakimxBrandId: b.id })) },
    { source: "catalog", brands: catalog.map((b) => ({ name: b.name, tecdocSupplierId: b.supplierId })) },
  ])
}

type StockRow = Extract<PartCodeLookupResult, { source: "stock" }>["part"]

async function findStockRows(workshopId: string, brand: string, code: string): Promise<StockRow[]> {
  const query = stockBrandCodeQuery(workshopId, brand, code)
  return query ? prisma.$queryRaw<StockRow[]>(query) : []
}

export async function lookupPartByBrandAndCode(
  scope: PartLookupScope,
  brand: string,
  code: string,
): Promise<PartCodeLookupResult | null> {
  const [stockRows, bakimxRows, catalogRows] = await Promise.all([
    scope.sources.stock ? findStockRows(scope.workshopId, brand, code) : [],
    scope.sources.bakimx
      ? findBakimxProductsByBrandAndCode(brand, code, scope.vehicleTypeId, scope.workshopId)
      : [],
    scope.sources.catalog && scope.vehicleTypeId != null
      ? findCachedArticlesByBrandAndCode(scope.vehicleTypeId, brand, code)
      : [],
  ])
  const candidates: PartCodeLookupResult[] = [
    ...stockRows.map((part): PartCodeLookupResult => ({ source: "stock", part })),
    ...bakimxRows.map((product): PartCodeLookupResult => ({ source: "bakimx", product })),
    ...catalogRows.map((article): PartCodeLookupResult => ({ source: "catalog", article })),
  ]
  return pickCodeMatch(brand, code, candidates)
}
