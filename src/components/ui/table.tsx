"use client"

import * as React from "react"

import { cn } from "@/lib/utils"

/**
 * GetirBakım yönetim paneli `ui/table.tsx` ile aynı görünüm (#1542): başlık
 * 40px (`h-10`), `font-medium` + `text-foreground`, hücre `p-2`, satır hover
 * `bg-muted/50`. Zebra (`even:`), `numeric` prop'u ve kalın başlık YOK —
 * GetirBakım panelinde de yok. Sayı sütunu hizası ve `tabular-nums` çağrı
 * yerinde verilir (`text-right tabular-nums`). Tablo her zaman bir kartın
 * (`bg-card`) içinde durur: `--muted` sayfa zeminiyle aynı tondadır, gri
 * zemindeki satırın hover'ı görünmez (docs/ui-control-sizing.md → Tablo).
 */

function Table({
  className,
  containerClassName,
  ...props
}: React.ComponentProps<"table"> & {
  /**
   * Tabloyu saran kaydırma kabına eklenen sınıflar.
   *
   * Yükseklik sınırı BURAYA verilmek zorunda, dış bir sarmalayıcıya değil:
   * `sticky` başlık en yakın KAYDIRAN atasına göre yapışır ve bu kap
   * `overflow-x-auto` yüzünden zaten bir kaydırma bağlamıdır. Dıştaki bir
   * `max-h` ile başlık hiç yapışmaz (BAK-75).
   */
  containerClassName?: string
}) {
  return (
    <div
      data-slot="table-container"
      className={cn("relative w-full overflow-x-auto", containerClassName)}
    >
      <table
        data-slot="table"
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </div>
  )
}

function TableHeader({ className, ...props }: React.ComponentProps<"thead">) {
  return (
    <thead
      data-slot="table-header"
      className={cn("[&_tr]:border-b", className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<"tbody">) {
  return (
    <tbody
      data-slot="table-body"
      className={cn("[&_tr:last-child]:border-0", className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<"tfoot">) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn(
        "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
        className
      )}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<"tr">) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        "border-b transition-colors hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted",
        className
      )}
      {...props}
    />
  )
}

function TableHead({ className, ...props }: React.ComponentProps<"th">) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        "h-10 px-2 text-left align-middle font-medium whitespace-nowrap text-foreground [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCell({ className, ...props }: React.ComponentProps<"td">) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        "p-2 align-middle whitespace-nowrap [&:has([role=checkbox])]:pr-0",
        className
      )}
      {...props}
    />
  )
}

function TableCaption({
  className,
  ...props
}: React.ComponentProps<"caption">) {
  return (
    <caption
      data-slot="table-caption"
      className={cn("mt-4 text-sm text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableRow,
  TableCell,
  TableCaption,
}
