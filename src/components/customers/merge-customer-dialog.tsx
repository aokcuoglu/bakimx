"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { Loader2, User, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from "@/components/ui/combobox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Badge } from "@/components/ui/badge"
import { Item, ItemContent, ItemDescription, ItemMedia, ItemTitle } from "@/components/ui/item"
import { Label } from "@/components/ui/label"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { MergeConfirmDialog, MergePreviewSummary, useCustomerMergePreview } from "@/components/customers/merge-preview"
import { formatPhoneTR } from "@/lib/format"
import type { UnifiedResult } from "@/lib/search/unified-results"
import { branchFetch, branchFetchErrorMessage } from "@/lib/branches/branch-closed-fetch"

type CustomerHit = Extract<UnifiedResult, { kind: "customer" }>
type Party = { id: string; label: string; phone: string }
import { useDebouncedValue } from "@/hooks/use-debounced-value"

const CUSTOMER_SEARCH_DEBOUNCE_MS = 250
const SEARCH_ENDPOINT = "/api/search/customer-vehicle"

/**
 * Müşteri detayından "Başka müşteriyle birleştir" (#1237): ikinci kaydı ara,
 * hangisinin kalacağını seç, önizlemeyi gör, onayla.
 */
export function MergeCustomerDialog({
  open,
  onOpenChange,
  customer,
  onCloseAutoFocus,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  customer: Party
  /** Tetikleyicisiz pencere: kapanınca odak açan öğeye (başlıktaki ⋯) döner (#1365). */
  onCloseAutoFocus?: (event: Event) => void
}) {
  const router = useRouter()
  const [target, setTarget] = useState<Party | null>(null)
  const [survivorId, setSurvivorId] = useState<string | null>(null)
  const [confirming, setConfirming] = useState(false)

  const survivor = target && survivorId === customer.id ? customer : target
  const duplicate = target && survivorId === customer.id ? target : target ? customer : null
  const preview = useCustomerMergePreview(
    open && survivor ? survivor.id : null,
    duplicate ? [duplicate.id] : [],
  )

  function reset() {
    setTarget(null)
    setSurvivorId(null)
    setConfirming(false)
  }

  function choose(hit: CustomerHit) {
    setTarget({ id: hit.customerId, label: hit.label, phone: hit.sublabel })
    // Varsayılan: bu kayıt seçilen kayda katılır (kopyanın detayından açılır).
    setSurvivorId(hit.customerId)
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) reset()
        onOpenChange(next)
      }}
    >
      <DialogContent className="sm:max-w-lg" onCloseAutoFocus={onCloseAutoFocus}>
        <DialogHeader>
          <DialogTitle>Başka müşteriyle birleştir</DialogTitle>
          <DialogDescription>
            Aynı kişi ya da firma için açılmış ikinci kaydı seçin. Araç, kabul, teklif, randevu, hatırlatma ve
            tahsilatlar kalacak kayda taşınır; diğer kayıt silinir.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          {target ? (
            <div className="space-y-2">
              <Label>Birleştirilecek müşteri</Label>
              <div className="flex items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground-strong">
                <User className="size-4" />
                <span className="min-w-0 flex-1 truncate font-medium text-foreground">{target.label}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label="Seçimi kaldır"
                  onClick={() => {
                    setTarget(null)
                    setSurvivorId(null)
                  }}
                >
                  <X />
                </Button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="merge-customer-search">Birleştirilecek müşteri</Label>
              <CustomerPicker inputId="merge-customer-search" excludeId={customer.id} onSelected={choose} />
            </div>
          )}

          {target ? (
            <div className="space-y-2">
              <p className="text-sm font-medium" id="merge-survivor-label">
                Ana kayıt (kalacak)
              </p>
              {/* Silinecek kaydı seçerken adlar kırpılmasın: her seçenek tam satır kart. */}
              <ToggleGroup
                type="single"
                variant="outline"
                size="row"
                orientation="vertical"
                aria-labelledby="merge-survivor-label"
                className="w-full"
                value={survivorId ?? ""}
                onValueChange={(value) => {
                  if (value) setSurvivorId(value)
                }}
              >
                {[customer, target].map((party) => {
                  const keeps = survivorId === party.id
                  return (
                    <ToggleGroupItem
                      key={party.id}
                      value={party.id}
                      className="w-full"
                      aria-label={`${party.label}${party.phone ? `, ${formatPhoneTR(party.phone)}` : ""}: ${keeps ? "kalacak" : "silinecek"}`}
                    >
                      <span className="flex w-full items-start gap-3">
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium break-words">{party.label}</span>
                          {party.phone ? <span className="block font-normal">{formatPhoneTR(party.phone)}</span> : null}
                        </span>
                        <Badge variant={keeps ? "primary-tint" : "destructive-tint"}>{keeps ? "Kalacak" : "Silinecek"}</Badge>
                      </span>
                    </ToggleGroupItem>
                  )
                })}
              </ToggleGroup>
            </div>
          ) : null}

          <MergePreviewSummary state={preview} />
        </div>

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Vazgeç
          </Button>
          <Button
            type="button"
            variant="destructive"
            disabled={preview.status !== "ready"}
            onClick={() => setConfirming(true)}
          >
            Birleştir
          </Button>
        </DialogFooter>

        {survivor && duplicate ? (
          <MergeConfirmDialog
            open={confirming}
            onOpenChange={setConfirming}
            survivorId={survivor.id}
            survivorLabel={survivor.label}
            duplicateIds={[duplicate.id]}
            duplicateLabels={[duplicate.label]}
            confirmDisabled={preview.status !== "ready"}
            onMerged={() => {
              const keptId = survivor.id
              reset()
              onOpenChange(false)
              if (keptId !== customer.id) router.replace(`/customers/${keptId}`)
              router.refresh()
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function CustomerPicker({
  inputId,
  excludeId,
  onSelected,
}: {
  inputId: string
  excludeId: string
  onSelected: (hit: CustomerHit) => void
}) {
  const [query, setQuery] = useState("")
  const [results, setResults] = useState<CustomerHit[]>([])
  const [loading, setLoading] = useState(false)
  const [searchError, setSearchError] = useState<string | null>(null)

  const trimmedQuery = query.trim()
  const searchEligible = trimmedQuery.length >= 1
  const debouncedQuery = useDebouncedValue(trimmedQuery, searchEligible ? CUSTOMER_SEARCH_DEBOUNCE_MS : 0)

  // Yazarken önceki cleanup isteği iptal eder; yalnız canlı ve gecikmeli sorgu eşitken ara.
  useEffect(() => {
    if (!searchEligible) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setResults([])
      setLoading(false)
      setSearchError(null)
      return
    }
    if (debouncedQuery !== trimmedQuery) return
    const controller = new AbortController()
    setLoading(true)
    setSearchError(null)
    branchFetch(`${SEARCH_ENDPOINT}?q=${encodeURIComponent(trimmedQuery)}`, { signal: controller.signal })
      .then((r) => {
        if (!r.ok) throw new Error(`search ${r.status}`)
        return r.json()
      })
      .then((d) => {
        if (controller.signal.aborted) return
        const list: UnifiedResult[] = Array.isArray(d?.results) ? d.results : []
        setResults(list.filter((x): x is CustomerHit => x.kind === "customer" && x.customerId !== excludeId))
      })
      .catch((err) => {
        if (controller.signal.aborted) return
        setResults([])
        setSearchError(branchFetchErrorMessage(err, "Arama yapılamadı. Tekrar deneyin."))
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false)
      })
    return () => controller.abort()
  }, [searchEligible, trimmedQuery, debouncedQuery, excludeId])

  return (
    <Combobox
      items={results}
      filter={() => true}
      itemToStringValue={(r: CustomerHit) => r.label}
      onInputValueChange={(v: string) => setQuery(v)}
      onValueChange={(r: CustomerHit | null) => {
        if (r) onSelected(r)
      }}
    >
      <ComboboxInput id={inputId} placeholder="Müşteri adı veya telefon ile ara…" />
      <ComboboxContent>
        <ComboboxEmpty>
          {loading ? (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Aranıyor…
            </span>
          ) : searchError ? (
            <span className="text-sm text-destructive-strong">{searchError}</span>
          ) : query.trim().length >= 1 ? (
            <span className="text-sm text-muted-foreground">Eşleşen müşteri yok</span>
          ) : (
            <span className="text-sm text-muted-foreground">Aramak için yazın</span>
          )}
        </ComboboxEmpty>
        <ComboboxList>
          {(r: CustomerHit) => (
            <ComboboxItem key={r.customerId} value={r}>
              <Item size="sm" className="w-full p-0">
                <ItemMedia>
                  <User className="size-4 text-muted-foreground" />
                </ItemMedia>
                <ItemContent className="gap-0.5">
                  <ItemTitle>{r.label}</ItemTitle>
                  <ItemDescription>{r.sublabel}</ItemDescription>
                </ItemContent>
              </Item>
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
