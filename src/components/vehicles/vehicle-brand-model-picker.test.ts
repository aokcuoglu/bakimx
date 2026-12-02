import { describe, expect, it } from "bun:test"
import { readFileSync } from "node:fs"
import path from "node:path"

const SRC = readFileSync(path.join(import.meta.dir, "vehicle-brand-model-picker.tsx"), "utf8")

describe("VehicleBrandModelPicker (#1124)", () => {
  it("marka araması/eşitliği Türkçe I'ya dayanıklı tr-search yardımcılarını kullanır", () => {
    // tr-lower "FIAT" = "fıat": çıplak toLocaleLowerCase("tr") "fia"/"fiat"i kaçırıyordu.
    expect(SRC).toContain('from "@/lib/tr-search"')
    expect(SRC).toContain("trIncludes(item.name, query)")
    expect(SRC).not.toContain('toLocaleLowerCase("tr")')
  })

  it("aynı markayı listeden seçmek yüklenmiş modelleri silmez", () => {
    // Tam ad yazılınca brandId yazarken çözülür; seçimde koşulsuz setModels([])
    // yükleme efektini yeniden tetiklemediği için model listesi boş kalıyordu.
    expect(SRC).toContain("if (b.id !== brandId) setModels([])")
    expect(SRC).not.toMatch(/setBrandId\(b\.id\)\s*\n\s*setModels\(\[\]\)/)
  })
})

describe("VehicleBrandModelPicker (#1342)", () => {
  it("yazarak marka değişince eski markanın modelleri ve sorgusu sıfırlanır", () => {
    expect(SRC).toContain("if (!hit || hit.id !== brandId)")
    expect(SRC).toContain('if (hit && hit.id !== brandId) setModelQuery("")')
  })

  it("100 ile kesilen liste ipucu gösterir", () => {
    expect(SRC).toContain("modelHintText(modelsHasMore, models.length, WORKSHOP_MODEL_LIMIT)")
    expect(SRC).toContain("text-muted-foreground")
  })
})
