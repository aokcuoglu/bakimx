"use client"

import { useEffect, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Input } from "@/components/ui/input"
import { Textarea } from "@/components/ui/textarea"
import { Label } from "@/components/ui/label"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { ChevronDown, Loader2, Plus, User } from "lucide-react"
import type { UnifiedResult } from "@/lib/search/unified-results"
import { formatPhoneTR, toTrUpper } from "@/lib/format"
import {
  ALLOW_DUPLICATE_PHONE_FIELD,
  type DuplicateKind,
  type ExistingCustomer,
} from "@/lib/customers/duplicate-phone"
import { DuplicateCustomerNotice } from "@/components/customers/duplicate-customer-notice"
import { CityDistrictFields } from "@/components/shared/forms/city-district-fields"
import { TaxIdentityFields } from "@/components/shared/forms/tax-identity-fields"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"
import { useDebouncedValue } from "@/hooks/use-debounced-value"

type CustomerHit = Extract<UnifiedResult, { kind: "customer" }>

const CUSTOMER_SEARCH_DEBOUNCE_MS = 250
const SEARCH_ENDPOINT = "/api/search/customer-vehicle"

export function CustomerSearchOrCreate({
  onSelected,
  autoFocus,
  inputId,
  initialName,
  initialType,
  initialCompanyName,
  initialFirstName,
  initialLastName,
  autoCreate,
}: {
  onSelected: (customerId: string, label: string) => void
  autoFocus?: boolean
  /** Dış bir <label htmlFor> ile eşleşmesi için arama kutusuna sabit id verir. */
  inputId?: string
  /** Pre-fills the "new customer" name (e.g. owner read from a ruhsat scan). */
  initialName?: string
  /** Pre-selects individual vs corporate in the create form (e.g. ruhsat corporate owner). */
  initialType?: "individual" | "corporate"
  /** Pre-fills the corporate company name. */
  initialCompanyName?: string
  /** Pre-fills the individual first/last name (overrides splitting initialName). */
  initialFirstName?: string
  initialLastName?: string
  /** When true and a seed name arrives, open the create form directly (skip search). */
  autoCreate?: boolean
}) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<CustomerHit[]>([])
  const [loading, setLoading] = useState(false)
  const [creating, setCreating] = useState(false)
  const [type, setType] = useState<"individual" | "corporate">("individual")
  const [firstName, setFirstName] = useState("")
  const [lastName, setLastName] = useState("")
  const [companyName, setCompanyName] = useState("")
  const [phone, setPhone] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  // Optional TC / tax / address fields, hidden behind a collapsible section.
  const [showExtra, setShowExtra] = useState(false)
  const [identityNumber, setIdentityNumber] = useState("")
  const [taxNumber, setTaxNumber] = useState("")
  const [taxOffice, setTaxOffice] = useState("")
  const [city, setCity] = useState("")
  const [district, setDistrict] = useState("")
  const [address, setAddress] = useState("")
  // When the entered phone (or a corporate tax number) already belongs to a
  // customer, the default path is selecting that customer. A same-phone new
  // record is the ghost exception; a tax-number match has no bypass (#1238).
  const [duplicates, setDuplicates] = useState<ExistingCustomer[]>([])
  const [duplicateKind, setDuplicateKind] = useState<DuplicateKind>("phone")
  const clearDuplicates = () => { setDuplicates([]); setError("") }

  const trimmedQuery = query.trim()
  const searchEligible = !creating && trimmedQuery.length >= 1
  const debouncedQuery = useDebouncedValue(trimmedQuery, searchEligible ? CUSTOMER_SEARCH_DEBOUNCE_MS : 0)

  // Yazarken önceki cleanup isteği iptal eder; yalnız canlı ve gecikmeli sorgu eşitken ara.
  useEffect(() => {
    if (!searchEligible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResults([])
      setLoading(false)
      return
    }
    if (debouncedQuery !== trimmedQuery) return
    const controller = new AbortController()
    setLoading(true)
    branchFetch(`${SEARCH_ENDPOINT}?q=${encodeURIComponent(trimmedQuery)}`, { signal: controller.signal })
      .then((r) => r.json())
      .then((d) => {
        if (controller.signal.aborted) return
        const list: UnifiedResult[] = Array.isArray(d?.results) ? d.results : []
        setResults(list.filter((x): x is CustomerHit => x.kind === "customer"))
      })
      .catch(() => { if (!controller.signal.aborted) setResults([]) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [searchEligible, trimmedQuery, debouncedQuery])

  function openCreate() {
    const t = initialType ?? "individual"
    setType(t)
    if (t === "corporate") {
      setCompanyName(initialCompanyName || query.trim() || initialName || "")
      setFirstName("")
      setLastName("")
    } else if (initialFirstName || initialLastName) {
      setFirstName(toTrUpper(initialFirstName || ""))
      setLastName(toTrUpper(initialLastName || ""))
      setCompanyName("")
    } else {
      const parts = (query.trim() || initialName || "").trim().split(/\s+/)
      setFirstName(toTrUpper(parts[0] || ""))
      setLastName(toTrUpper(parts.slice(1).join(" ")))
      setCompanyName("")
    }
    setPhone("")
    setBusy(false)
    setError("")
    setDuplicates([])
    setShowExtra(false)
    setIdentityNumber("")
    setTaxNumber("")
    setTaxOffice("")
    setCity("")
    setDistrict("")
    setAddress("")
    setCreating(true)
  }

  // OCR sahip tespit edince (autoCreate) oluşturma formunu doğru tip+isimle doğrudan aç.
  // Her yeni seed için bir kez; kullanıcı Vazgeç derse aynı seed'e tekrar açılmaz.
  const autoSeededRef = useRef("")
  useEffect(() => {
    const seed = (initialCompanyName || initialName || "").trim()
    if (autoCreate && seed && autoSeededRef.current !== seed) {
      autoSeededRef.current = seed
      openCreate()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoCreate, initialName, initialCompanyName])

  async function handleCreate(allowDuplicate = false) {
    setError("")
    if (!allowDuplicate) setDuplicates([])
    if (!phone.trim()) { setError("Telefon zorunludur"); return }
    if (type === "individual" && !firstName.trim()) { setError("Ad zorunludur"); return }
    if (type === "corporate" && !companyName.trim()) { setError("Şirket adı zorunludur"); return }
    setBusy(true)
    try {
      const cf = new FormData()
      cf.set("type", type)
      // Send fullName so the server's superRefine accepts an individual with no
      // surname (Soyad is optional in this minimal form); firstName/lastName are
      // still stored structurally server-side.
      if (type === "individual") { cf.set("firstName", firstName); cf.set("lastName", lastName); cf.set("fullName", [firstName.trim(), lastName.trim()].filter(Boolean).join(" ")) }
      else { cf.set("companyName", companyName) }
      cf.set("phone", phone)
      // Optional fields — send only what's relevant to the selected type so a
      // stale value (e.g. a TC typed before switching to corporate) never leaks.
      if (type === "individual") { if (identityNumber.trim()) cf.set("identityNumber", identityNumber.trim()) }
      else { if (taxNumber.trim()) cf.set("taxNumber", taxNumber.trim()); if (taxOffice.trim()) cf.set("taxOffice", taxOffice.trim()) }
      if (city.trim()) cf.set("city", city.trim())
      if (district.trim()) cf.set("district", district.trim())
      if (address.trim()) cf.set("address", address.trim())
      if (allowDuplicate) cf.set(ALLOW_DUPLICATE_PHONE_FIELD, "on")
      const res = await branchFetch("/api/customers", { method: "POST", body: cf })
      const data = await res.json() as {
        success?: boolean
        id?: string
        error?: string
        duplicateKind?: DuplicateKind
        existingCustomer?: ExistingCustomer
        existingCustomers?: ExistingCustomer[]
      }
      const existing = data.existingCustomers?.length
        ? data.existingCustomers
        : data.existingCustomer
          ? [data.existingCustomer]
          : []
      if (existing.length) {
        const kind = data.duplicateKind ?? "phone"
        setDuplicateKind(kind)
        // Vergi no eşleşmesi alanın altında da gösterilir; alan kapalı bölümdeyse açılır.
        if (kind === "taxNumber") setShowExtra(true)
        setDuplicates(existing)
        setError(data.error || "")
        setBusy(false)
        return
      }
      if (!data?.success || !data.id) { setError(data?.error || "Müşteri oluşturulamadı"); setBusy(false); return }
      const label = type === "corporate" ? companyName.trim() : [firstName.trim(), lastName.trim()].filter(Boolean).join(" ")
      setBusy(false)
      onSelected(data.id, label)
    } catch (err) {
      setError(branchFetchErrorMessage(err, "Bir hata oluştu")); setBusy(false)
    }
  }

  if (creating) {
    return (
      <div className="space-y-3 rounded-md border border-border p-3">
        <div className="flex gap-2">
          <Button type="button" size="sm" variant={type === "individual" ? "secondary" : "outline"} className="flex-1" onClick={() => { setType("individual"); clearDuplicates() }}>Bireysel</Button>
          <Button type="button" size="sm" variant={type === "corporate" ? "secondary" : "outline"} className="flex-1" onClick={() => { setType("corporate"); clearDuplicates() }}>Kurumsal</Button>
        </div>
        {type === "individual" ? (
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1"><Label>Ad *</Label><Input autoFocus value={firstName} onChange={(e) => setFirstName(toTrUpper(e.target.value))} /></div>
            <div className="space-y-1"><Label>Soyad</Label><Input value={lastName} onChange={(e) => setLastName(toTrUpper(e.target.value))} /></div>
          </div>
        ) : (
          <div className="space-y-1"><Label>Şirket adı *</Label><Input autoFocus value={companyName} onChange={(e) => setCompanyName(e.target.value)} /></div>
        )}
        <div className="space-y-1"><Label>Telefon *</Label><Input value={phone} onChange={(e) => { setPhone(formatPhoneTR(e.target.value)); clearDuplicates() }} inputMode="tel" placeholder="0544 515 74 08" /></div>
        <Collapsible open={showExtra} onOpenChange={setShowExtra}>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="outline" size="row" className="w-full justify-between text-foreground">
              <span>Ek bilgiler (opsiyonel)</span>
              <ChevronDown className={`size-4 transition-transform ${showExtra ? "rotate-180" : ""}`} />
            </Button>
          </CollapsibleTrigger>

          <CollapsibleContent>
            <div className="mt-3 space-y-3 rounded-sm border border-border p-3">
              <TaxIdentityFields
                identityNumber={identityNumber}
                taxNumber={taxNumber}
                taxOffice={taxOffice}
                onIdentityChange={setIdentityNumber}
                onTaxNumberChange={(v) => { setTaxNumber(v); clearDuplicates() }}
                onTaxOfficeChange={setTaxOffice}
                errors={
                  duplicates.length > 0 && duplicateKind === "taxNumber"
                    ? { taxNumber: "Bu vergi numarası başka bir müşteride kayıtlı" }
                    : undefined
                }
              />
              <CityDistrictFields
                city={city}
                district={district}
                onCityChange={setCity}
                onDistrictChange={setDistrict}
              />
              <div className="space-y-1.5">
                <Label>Adres</Label>
                <Textarea value={address} onChange={(e) => setAddress(e.target.value)} rows={2} placeholder="Mahalle / Sokak / No" />
              </div>
            </div>
          </CollapsibleContent>
        </Collapsible>
        {duplicates.length > 0 ? (
          <DuplicateCustomerNotice
            kind={duplicateKind}
            duplicates={duplicates}
            onUseExisting={(customer) => onSelected(customer.id, customer.label)}
            onCreateAnyway={duplicateKind === "phone" ? () => void handleCreate(true) : undefined}
            createAnywayLabel="Yine de yeni müşteri oluştur"
            pending={busy}
            variant="bare"
          />
        ) : error ? (
          <p className="text-sm text-destructive-strong">{error}</p>
        ) : null}
        {/* Eşleşme gösterilirken alt şerit eylem değiştirmez: seçim ya da
            "Yine de …" uyarının içinde; burada yalnız Vazgeç kalır. */}
        <div className="flex justify-end gap-2">
          <Button type="button" size="sm" variant="ghost" onClick={() => { setCreating(false); clearDuplicates() }}>Vazgeç</Button>
          {duplicates.length === 0 && (
            <Button variant="foreground" type="button" size="sm" onClick={() => void handleCreate()} disabled={busy}>
              {busy ? <Loader2 className="size-4 animate-spin" /> : "Müşteriyi oluştur"}
            </Button>
          )}
        </div>
      </div>
    )
  }

  return (
    <Combobox
      items={results}
      filter={() => true}
      itemToStringValue={(r: CustomerHit) => r.label}
      onInputValueChange={(v: string) => setQuery(v)}
      onValueChange={(r: CustomerHit | null) => { if (r) onSelected(r.customerId, r.label) }}
    >
      <ComboboxInput
        id={inputId}
        autoFocus={autoFocus}
        placeholder="Müşteri adı veya telefon ile ara…"
        onKeyDown={(e) => {
          if (e.key !== "Enter") return
          // Ok tuşuyla bir seçenek vurgulanmışsa (aria-activedescendant),
          // Base UI onu normal şekilde seçsin.
          if (e.currentTarget.getAttribute("aria-activedescendant")) return
          // Doğrudan input'ta Enter: Base UI'nın Enter'da popup'ı kapatıp
          // input'u (boş) seçili değere geri döndürme davranışını durdur ve
          // kararı biz verelim — eşleşen ilk müşteri varsa onu seç, yoksa
          // "Yeni müşteri" oluşturma formunu (yazılan adla) aç.
          e.preventBaseUIHandler()
          e.preventDefault()
          if (loading || query.trim().length < 1) return
          const first = results[0]
          if (first) onSelected(first.customerId, first.label)
          else openCreate()
        }}
      />
      <ComboboxContent>
        <ComboboxEmpty className="p-0">
          {loading ? (
            <span className="flex items-center gap-2 py-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Aranıyor…</span>
          ) : query.trim().length >= 1 ? (
            <div className="flex w-full items-center gap-2 p-2">
              <span className="text-xs text-muted-foreground">«{query.trim()}» yok —</span>
              <Button variant="foreground" type="button" size="sm" onClick={openCreate}><Plus className="size-4 mr-1" /> Yeni müşteri</Button>
            </div>
          ) : (
            <span className="py-2 text-sm text-muted-foreground">Aramak için yazın</span>
          )}
        </ComboboxEmpty>
        <ComboboxList>
          {(r: CustomerHit) => (
            <ComboboxItem key={r.customerId} value={r}>
              <Item size="sm" className="w-full p-0">
                <ItemMedia><User className="size-4 text-muted-foreground" /></ItemMedia>
                <ItemContent className="gap-0.5"><ItemTitle>{r.label}</ItemTitle><ItemDescription>{r.sublabel}</ItemDescription></ItemContent>
              </Item>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
