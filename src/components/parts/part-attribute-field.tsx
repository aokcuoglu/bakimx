"use client"

import { useEffect, useState } from "react"
import {
  Autocomplete,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteContent,
  AutocompleteList,
  AutocompleteItem,
  AutocompleteEmpty,
} from "@/components/ui/autocomplete"
import {
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  type InputGroupAppearance,
} from "@/components/ui/input-group"
import type { InputSize } from "@/components/ui/input"
import { Plus, Search, XIcon } from "lucide-react"
import { freeTextCommit, type AttrOption } from "@/components/parts/part-attribute-commit"
import { usePartAttrOptions } from "@/components/parts/part-attr-options"

/**
 * Parça satırının Marka/Kategori alanı: katalog (cache'li TecDoc) önerisi sunar
 * AMA serbest metin de kabul eder. Base UI Combobox katı liste-seçim olduğu için
 * (free-form değil) Autocomplete kullanılır. Yazılan metin bir öneriyle
 * eşleşmezse liste altında `＋ "{yazılan}" ekle` aksiyonu belirir; commit yalnız
 * bu aksiyon ile (Enter/blur otomatik commit YOK — kazara kayıt önlenir).
 * Araç TecDoc'a bağlı değilse (vehicleTypeId=null) fetch yapılmaz; saf serbest
 * metin girişi olur.
 */
export function PartAttributeField({
  kind,
  vehicleTypeId,
  value,
  disabled,
  onSelect,
  onCommitFreeText,
  onClear,
  onQueryChange,
  onOpenPicker,
  hideClear,
  size = "default",
  appearance,
  id,
}: {
  kind: "brand" | "category"
  vehicleTypeId: number | null
  value: string
  disabled?: boolean
  onSelect: (id: number, name: string) => void
  onCommitFreeText: (value: string) => void
  onClear: () => void
  /** Yazılan (henüz commit EDİLMEMİŞ) serbest metni dışarı bildirir — tüketici
   *  submit'te bunu flush edebilir (ör. modal "Ekle"). Liste satırları geçmez. */
  onQueryChange?: (value: string) => void
  onOpenPicker?: () => void
  /** Liste satırlarında (statik görünüm) temizle X'ini gizle. */
  hideClear?: boolean
  /** Input ölçeği (docs/ui-control-sizing.md): kalem satırında `compact`. */
  size?: InputSize
  /** Görünüm (#952): satır içi hayalet / sessiz / yumuşak alan. */
  appearance?: InputGroupAppearance
  /** `Label htmlFor` bağı — Base UI girdi kimliğini kendi üretir, açıkça verilir. */
  id?: string
}) {
  // Seçenekler artık her hücrede ayrı fetch edilmez: grid seviyesindeki
  // PartAttrOptionsProvider araç başına TEK sefer çeker, buradan paylaşılır.
  const { options, loaded } = usePartAttrOptions(kind)
  const [query, setQuery] = useState(value)

  // Dış value (kayıtlı row.brand/category) → iç query senkronu (React↔prop).
  useEffect(() => {
    if (value !== query) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setQuery(value)
    }
    // yalnız dış value değişimini izler
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const placeholder = kind === "brand" ? "Marka" : "Kategori"
  const commit = freeTextCommit(query, options, value)
  const linked = vehicleTypeId != null
  const showFooter = commit.show || (linked && !!onOpenPicker)

  return (
    <Autocomplete
      items={options}
      value={query}
      autoHighlight
      openOnInputClick
      itemToStringValue={(o: AttrOption) => o.label}
      onValueChange={(v: string) => { setQuery(v); onQueryChange?.(v) }}
    >
      <AutocompleteInputGroup size={size} appearance={appearance}>
        <AutocompleteInput
          id={id}
          render={
            <InputGroupInput placeholder={placeholder} disabled={disabled} title={value || undefined} />
          }
        />
        {value && !disabled && !hideClear && (
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              aria-label="Temizle"
              // Input blur'ı popup'ı onClick'ten önce kapatmasın diye focus'u koru.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => { onClear(); setQuery("") }}
            >
              <XIcon />
            </InputGroupButton>
          </InputGroupAddon>
        )}
      </AutocompleteInputGroup>
      <AutocompleteContent>
        <AutocompleteEmpty>{loaded ? "Bulunamadı" : "Yükleniyor…"}</AutocompleteEmpty>
        <AutocompleteList>
          {(o: AttrOption) => (
            <AutocompleteItem
              key={o.id}
              value={o}
              onClick={() => { onSelect(o.id, o.label); setQuery(o.label) }}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate">{o.label}</span>
                {o.sub && (
                  <span className="block truncate text-[11px] text-muted-foreground">{o.sub}</span>
                )}
              </span>
            </AutocompleteItem>
          )}
        </AutocompleteList>
        {showFooter && (
          <div className="space-y-0.5 border-t border-border p-1">
            {commit.show && (
              <InputGroupButton
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onCommitFreeText(commit.value); setQuery(commit.value) }}
              >
                <Plus />
                <span className="truncate">&ldquo;{commit.value}&rdquo; ekle</span>
              </InputGroupButton>
            )}
            {linked && onOpenPicker && (
              <InputGroupButton
                size="sm"
                variant="ghost"
                className="w-full justify-start"
                onMouseDown={(e) => e.preventDefault()}
                onClick={onOpenPicker}
              >
                <Search />
                Katalogda ara →
              </InputGroupButton>
            )}
          </div>
        )}
      </AutocompleteContent>
    </Autocomplete>
  )
}
