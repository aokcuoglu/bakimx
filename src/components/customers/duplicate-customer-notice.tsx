"use client"

import type { Ref } from "react"
import Link from "next/link"
import { AlertTriangle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import type { DuplicateKind, ExistingCustomer } from "@/lib/customers/duplicate-phone"

/** Mevcut kaydı düzenlerken ("Yine de kaydet") telefon eşleşmesinin açıklaması. */
export const EDIT_PHONE_HINT = "Aynı numara başka bir müşteride de kayıtlı. Doğruysa yine de kaydedebilirsiniz."

/** Uyarıyı görünür alana kaydırır; azaltılmış hareket tercihinde animasyonsuz. */
export function revealDuplicateNotice(element: HTMLElement | null) {
  if (!element) return
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches
  element.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" })
}

/**
 * Mükerrer müşteri uyarısı — yeni müşteri formu, müşteri arama/oluşturma ve
 * araç kabulü sahip kartı aynı bileşeni kullanır (#1238).
 *
 * Varsayılan yol mevcut müşteriyi kullanmaktır: her eşleşmenin yanında birincil
 * eylem durur. Telefon eşleşmesinde yeni kayıt istisnadır ve yalnız ghost
 * "Yine de …" eylemiyle açılır. Vergi numarası eşleşmesinde yeni kayıt yolu
 * yoktur — sunucu zaten engeller, burada yalnız mevcut kaydı seçme yolu kalır.
 */
export function DuplicateCustomerNotice({
  kind,
  duplicates,
  onUseExisting,
  existingHref,
  useExistingLabel = "Bu müşteriyi kullan",
  onCreateAnyway,
  createAnywayLabel = "Yine de yeni müşteri oluştur",
  pending = false,
  hint,
  variant = "card",
  ref,
}: {
  kind: DuplicateKind
  /** Eşleşen müşteriler (boşsa hiçbir şey çizilmez). */
  duplicates: ExistingCustomer[]
  /** Mevcut müşteriyle devam et (form o müşteriyle sürer). */
  onUseExisting?: (customer: ExistingCustomer) => void
  /** `onUseExisting` yoksa birincil eylem bu adrese giden bağlantıdır. */
  existingHref?: (customer: ExistingCustomer) => string
  useExistingLabel?: string
  /** Aynı telefonla yine de kaydet — vergi numarası eşleşmesinde hiç çizilmez. */
  onCreateAnyway?: () => void
  createAnywayLabel?: string
  pending?: boolean
  /** Varsayılan açıklamanın yerine geçer (ör. düzenlemede "Yine de kaydet" bağlamı). */
  hint?: string
  /**
   * `card`: kendi beyaz kartı (sayfa zemininde). `bare`: zaten çerçeveli bir
   * kabın içinde; zemin/dolgu yok, satır köşeleri bir kademe küçülür.
   */
  variant?: "card" | "bare"
  ref?: Ref<HTMLDivElement>
}) {
  if (duplicates.length === 0) return null
  const tax = kind === "taxNumber"
  const single = duplicates.length === 1
  const heading = tax
    ? single
      ? "Bu vergi numarası şu müşteride kayıtlı"
      : "Bu vergi numarası şu müşterilerde kayıtlı"
    : single
      ? "Bu numara şu müşteride kayıtlı"
      : "Bu numara şu müşterilerde kayıtlı"
  const description =
    hint ??
    (tax
      ? "Aynı vergi numarasıyla ikinci müşteri açılamaz."
      : "Mevcut müşteriyi kullanın; yeni kayıt yalnız farklı bir kişi ya da firma içinse açılmalı.")
  const bare = variant === "bare"
  const showCreateAnyway = !tax && !!onCreateAnyway

  return (
    <div ref={ref} role="alert" className={cn("scroll-mt-20 space-y-3", !bare && "rounded-xl bg-card p-4")}>
      <div className="flex items-start gap-2">
        <AlertTriangle
          className={cn("mt-0.5 size-4 shrink-0", tax ? "text-destructive-strong" : "text-warning-strong")}
          aria-hidden
        />
        <div className="min-w-0 space-y-0.5">
          <p className="text-sm font-semibold text-foreground">{heading}</p>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>

      <ul className="space-y-2">
        {duplicates.map((customer) => (
          <li
            key={customer.id}
            className={cn(
              "flex flex-col gap-2 border border-border p-3 sm:flex-row sm:items-center sm:justify-between",
              bare ? "rounded-sm" : "rounded-md",
            )}
          >
            <span className="min-w-0 break-words text-sm font-medium text-foreground">{customer.label}</span>
            {onUseExisting ? (
              <Button
                type="button"
                variant="foreground"
                className="w-full sm:w-auto"
                disabled={pending}
                onClick={() => onUseExisting(customer)}
              >
                {useExistingLabel}
              </Button>
            ) : existingHref ? (
              <Button asChild variant="foreground" className="w-full sm:w-auto">
                <Link href={existingHref(customer)}>{useExistingLabel}</Link>
              </Button>
            ) : null}
          </li>
        ))}
      </ul>

      {showCreateAnyway && (
        <Button
          type="button"
          variant="ghost"
          className="w-full sm:w-auto"
          disabled={pending}
          onClick={onCreateAnyway}
        >
          {createAnywayLabel}
        </Button>
      )}
    </div>
  )
}
