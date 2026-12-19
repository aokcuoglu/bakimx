"use client"

import * as React from "react"
import { Select as SelectPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { resolveSelectValueChange } from "@/lib/ui/select-value-change"
import { fieldToneClasses, type FieldTone } from "./field-tone"
import { ChevronDownIcon, CheckIcon, ChevronUpIcon } from "lucide-react"

/**
 * Radix `<Select.Item value="">` çağrısını runtime'da reddeder ("must have a
 * value prop that is not an empty string") — boş dizeyi "seçim yok" için
 * ayırmıştır. Base UI böyle bir kısıt koymuyordu ve BakımX'te 28 çağrı yeri
 * "Tümü / Seçilmedi / Belirtilmedi" kalemini `value=""` ile veriyor.
 *
 * Boş dizeyi bileşen sınırında tek bir nöbetçi değere çeviriyoruz ve
 * `onValueChange` geri dönerken yine boş dizeye indiriyoruz; çağrı yerlerinin
 * sözleşmesi ("boş dize = seçim yok") aynen kalıyor. Kökün `value`'su
 * dokunulmadan geçer: Radix `value === ""` durumunu placeholder göster olarak
 * yorumlar, yani boş seçimde tetikleyicide yine filtre etiketi ("Durum",
 * "Bakım Türü") görünür — üç bitişik filtrenin üçünün birden "Tümü" yazması
 * bu sayede olmaz.
 *
 * Koruma (#907): kontrollü değer doluyken `SelectItem`'dan gelmeyen ham `""`
 * gizli yerel select'in sahte yayımıdır ("satır içi oluştur → seç" akışında
 * seçenek ve değer aynı render'da verilince) ve yutulur; gerçek "seçim yok"
 * her zaman nöbetçi değerle gelir.
 */
const EMPTY_VALUE = "__bakimx-empty__"

function Select({
  onValueChange,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Root>) {
  return (
    <SelectPrimitive.Root
      data-slot="select"
      onValueChange={
        onValueChange &&
        ((value: string) => {
          // Gizli yerel select'in sahte "" yayımını yutar (#907,
          // lib/ui/select-value-change.ts).
          const next = resolveSelectValueChange(value, props.value, EMPTY_VALUE)
          if (next !== null) onValueChange(next)
        })
      }
      {...props}
    />
  )
}

function SelectGroup({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Group>) {
  return (
    <SelectPrimitive.Group
      data-slot="select-group"
      className={cn("scroll-my-1 p-1", className)}
      {...props}
    />
  )
}

function SelectValue({
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Value>) {
  return <SelectPrimitive.Value data-slot="select-value" {...props} />
}

function SelectTrigger({
  className,
  size = "default",
  tone = "default",
  children,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Trigger> & {
  size?: "sm" | "default" | "compact"
  tone?: FieldTone
}) {
  return (
    <SelectPrimitive.Trigger
      data-slot="select-trigger"
      data-size={size}
      data-tone={tone === "default" ? undefined : tone}
      className={cn(
        "flex w-fit items-center justify-between gap-1.5 rounded-(--control-radius) border border-input bg-card py-0 pr-3 pl-(--field-px) text-(length:--control-fs) font-normal leading-5 tracking-[-0.01em] whitespace-nowrap transition-colors outline-none select-none focus-visible:border-ring focus-visible:ring-4 focus-visible:ring-ring/20 disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-4 aria-invalid:ring-destructive/10 data-placeholder:text-muted-foreground data-[size=default]:h-(--control-h) data-[size=sm]:h-(--control-h-sm) data-[size=compact]:h-(--control-h-xs) data-[size=compact]:text-(length:--control-fs-xs) *:data-[slot=select-value]:line-clamp-1 *:data-[slot=select-value]:flex *:data-[slot=select-value]:items-center *:data-[slot=select-value]:gap-1.5 dark:bg-input/30 dark:aria-invalid:border-destructive/50 dark:aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
        fieldToneClasses,
        className
      )}
      {...props}
    >
      {children}
      <SelectPrimitive.Icon asChild>
        <ChevronDownIcon className="pointer-events-none size-4 text-muted-foreground" />
      </SelectPrimitive.Icon>
    </SelectPrimitive.Trigger>
  )
}

function SelectContent({
  className,
  children,
  position = "popper",
  align = "start",
  sideOffset = 4,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Content>) {
  return (
    <SelectPrimitive.Portal>
      <SelectPrimitive.Content
        data-slot="select-content"
        className={cn(
          "relative z-50 max-h-(--radix-select-content-available-height) w-(--radix-select-trigger-width) origin-(--radix-select-content-transform-origin) overflow-x-hidden overflow-y-auto rounded-lg bg-popover p-1 text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
          className
        )}
        position={position}
        align={align}
        sideOffset={sideOffset}
        {...props}
      >
        {/*
          Radix kaydırma okları (ScrollUp/DownButton) bilinçli olarak YOK (#1172):
          yukarı ok montajında odaklı kalemi `scrollIntoView` ile geri çeker —
          dokunmatikte odak ilk kalemde kaldığından liste başa döner — aşağı ok da
          parmak üstünden geçince 50 ms'lik otomatik kaydırma başlatır. İkisi
          telefonda sonsuz bir salınım üretiyordu. Liste doğal kaydırılır.
        */}
        <SelectPrimitive.Viewport
          data-position={position}
          className="w-full"
        >
          {children}
        </SelectPrimitive.Viewport>
      </SelectPrimitive.Content>
    </SelectPrimitive.Portal>
  )
}

function SelectLabel({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Label>) {
  return (
    <SelectPrimitive.Label
      data-slot="select-label"
      className={cn("px-1.5 py-1 text-xs text-muted-foreground", className)}
      {...props}
    />
  )
}

function SelectItem({
  className,
  children,
  value,
  description,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Item> & {
  /**
   * Listede etiketin altında görünen açıklama. `ItemText`'in DIŞINDA kalır:
   * Radix tetikleyicideki seçili değeri `ItemText`'in içeriğini taşıyarak
   * basar, açıklama oraya yazılsa rol adıyla birlikte tetikleyiciye de düşer
   * (Base UI'de `items=` eşlemesi olduğu için bu sorun yoktu).
   */
  description?: React.ReactNode
}) {
  return (
    <SelectPrimitive.Item
      data-slot="select-item"
      value={value === "" ? EMPTY_VALUE : value}
      className={cn(
        "relative flex min-h-(--control-h) w-full cursor-default items-center gap-1.5 rounded-md py-1.5 pr-8 pl-3 text-(length:--control-fs) leading-5 outline-hidden select-none focus:bg-accent focus:text-accent-foreground not-data-[variant=destructive]:focus:**:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4 *:[span]:last:flex *:[span]:last:items-center *:[span]:last:gap-2",
        className
      )}
      {...props}
    >
      <span className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
        <SelectPrimitive.ItemIndicator>
          <CheckIcon className="pointer-events-none" />
        </SelectPrimitive.ItemIndicator>
      </span>
      {description ? (
        <span className="flex min-w-0 flex-col items-start gap-0">
          <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
          <span className="text-xs text-muted-foreground">{description}</span>
        </span>
      ) : (
        <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
      )}
    </SelectPrimitive.Item>
  )
}

function SelectSeparator({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.Separator>) {
  return (
    <SelectPrimitive.Separator
      data-slot="select-separator"
      className={cn("pointer-events-none -mx-1 my-1 h-px bg-border", className)}
      {...props}
    />
  )
}

function SelectScrollUpButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollUpButton>) {
  return (
    <SelectPrimitive.ScrollUpButton
      data-slot="select-scroll-up-button"
      className={cn(
        "z-10 flex cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronUpIcon />
    </SelectPrimitive.ScrollUpButton>
  )
}

function SelectScrollDownButton({
  className,
  ...props
}: React.ComponentProps<typeof SelectPrimitive.ScrollDownButton>) {
  return (
    <SelectPrimitive.ScrollDownButton
      data-slot="select-scroll-down-button"
      className={cn(
        "z-10 flex cursor-default items-center justify-center bg-popover py-1 [&_svg:not([class*='size-'])]:size-4",
        className
      )}
      {...props}
    >
      <ChevronDownIcon />
    </SelectPrimitive.ScrollDownButton>
  )
}

export {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectScrollDownButton,
  SelectScrollUpButton,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
}
