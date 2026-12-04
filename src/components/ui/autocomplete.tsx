"use client"

import { Autocomplete as AutocompletePrimitive } from "@base-ui/react/autocomplete"

import { cn } from "@/lib/utils"
import { letPopupListScrollInModal } from "@/components/ui/popup-list-scroll"
import type { InputSize } from "@/components/ui/input"
import { InputGroup, type InputGroupAppearance } from "@/components/ui/input-group"

/**
 * Serbest-form arama için shadcn-stili Autocomplete (Base UI). Combobox'tan farkı:
 * girilen metin bir seçime kilitlenmez — kullanıcı serbest yazabilir, öneriler
 * altında listelenir. Async sonuçlar için `filter={null}` ile built-in filtre
 * kapatılır ve `items` doğrudan sunucu sonuçlarıyla beslenir.
 */
const Autocomplete = AutocompletePrimitive.Root

function AutocompleteInput({ onKeyDown, ...props }: AutocompletePrimitive.Input.Props) {
  return (
    <AutocompletePrimitive.Input
      data-slot="autocomplete-input"
      onKeyDown={(event) => {
        onKeyDown?.(event)
        // Liste KAPALIYKEN Base UI Escape'te input değerini sessizce temizliyor —
        // serbest yazılan metin (tedarikçi adı, işçilik adı, marka) yok oluyor.
        // Liste AÇIKKEN Escape'in listeyi kapatma davranışı korunmalı, o yüzden
        // yalnız kapalıyken susturuyoruz. Tarayıcıda ölçüldü: guard'sız 2. Escape
        // değeri boşaltıyor, guard'lı ikisinde de değer duruyor (BAK-190).
        if (
          event.key === "Escape" &&
          event.currentTarget.getAttribute("aria-expanded") !== "true"
        ) {
          event.preventBaseUIHandler()
        }
      }}
      {...props}
    />
  )
}

/**
 * Autocomplete'in `InputGroup` kabı. Girdi eklentili bir grupta duruyorsa
 * (🔍 / X düğmesi, SKU çipi) `InputGroup` yerine bu kullanılır: Base UI grubu
 * popup'ın çapası olarak kaydeder, liste girdinin değil kutunun tam genişliğinde
 * ve hizasında açılır (#888 — eklenti genişliği kadar dar kalıyordu). Gruba
 * basmak da girdiyi odaklar. Ölçü `InputGroup` ile aynı `size` prop'undan.
 */
function AutocompleteInputGroup({
  size = "default",
  appearance,
  className,
  ...props
}: Omit<AutocompletePrimitive.InputGroup.Props, "render" | "className"> & {
  size?: InputSize
  appearance?: InputGroupAppearance
  className?: string
}) {
  return (
    <AutocompletePrimitive.InputGroup
      render={<InputGroup size={size} appearance={appearance} className={className} />}
      {...props}
    />
  )
}

function AutocompleteContent({
  className,
  side = "bottom",
  sideOffset = 6,
  align = "start",
  collisionAvoidance,
  collisionBoundary,
  collisionPadding,
  ...props
}: AutocompletePrimitive.Popup.Props &
  Pick<AutocompletePrimitive.Positioner.Props, "side" | "align" | "sideOffset" | "collisionAvoidance" | "collisionBoundary" | "collisionPadding">) {
  return (
    <AutocompletePrimitive.Portal>
      <AutocompletePrimitive.Positioner
        side={side}
        sideOffset={sideOffset}
        align={align}
        collisionAvoidance={collisionAvoidance}
        collisionBoundary={collisionBoundary}
        collisionPadding={collisionPadding}
        // Radix modals disable pointer events on body. A portalled popup must
        // restore them and sit above the modal, just like ComboboxContent.
        className="pointer-events-auto isolate z-[60]"
      >
        <AutocompletePrimitive.Popup
          data-slot="autocomplete-content"
          // Radix modal kaydırma kilidi portal'daki listeyi bloke etmesin (#1141).
          ref={letPopupListScrollInModal}
          className={cn(
            "group/autocomplete-content relative max-h-(--available-height) w-(--anchor-width) max-w-(--available-width) origin-(--transform-origin) overflow-hidden rounded-lg bg-popover text-popover-foreground shadow-md ring-1 ring-foreground/10 duration-100 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95",
            className
          )}
          {...props}
        />
      </AutocompletePrimitive.Positioner>
    </AutocompletePrimitive.Portal>
  )
}

function AutocompleteList({ className, ...props }: AutocompletePrimitive.List.Props) {
  return (
    <AutocompletePrimitive.List
      data-slot="autocomplete-list"
      className={cn(
        "no-scrollbar max-h-[min(--spacing(80),calc(var(--available-height,--spacing(80))---spacing(9)))] scroll-py-1 overflow-y-auto overscroll-contain p-1 data-empty:p-0",
        className
      )}
      {...props}
    />
  )
}

function AutocompleteItem({ className, ...props }: AutocompletePrimitive.Item.Props) {
  return (
    <AutocompletePrimitive.Item
      data-slot="autocomplete-item"
      className={cn(
        "relative flex min-h-(--control-h) w-full cursor-default items-center gap-2 rounded-md px-3 py-1.5 text-(length:--control-fs) outline-hidden select-none data-highlighted:bg-accent data-highlighted:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0",
        className
      )}
      {...props}
    />
  )
}

function AutocompleteEmpty({ className, ...props }: AutocompletePrimitive.Empty.Props) {
  return (
    <AutocompletePrimitive.Empty
      data-slot="autocomplete-empty"
      className={cn(
        "hidden w-full justify-center px-3 py-2 text-center text-sm text-muted-foreground group-data-empty/autocomplete-content:flex",
        className
      )}
      {...props}
    />
  )
}

export {
  Autocomplete,
  AutocompleteInput,
  AutocompleteInputGroup,
  AutocompleteContent,
  AutocompleteList,
  AutocompleteItem,
  AutocompleteEmpty,
}
