"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, toast, useSonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon, XIcon } from "lucide-react"

import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { useModalOpen, useModalSideOpen } from "@/components/ui/modal-presence"
import { ToastFocusBridge } from "@/components/ui/toast-focus-bridge"
import {
  TOAST_HINT_MIN_WIDTH_QUERY,
  TOAST_HINT_POINTER_QUERY,
  TOAST_HOTKEY,
  TOAST_TOP_OFFSET_PX,
  TOAST_TOP_WHEN_MODAL_QUERY,
  TOAST_WIDTH_PX,
  duplicateToastIds,
  nextHintPhase,
  toastHintAnchor,
  toastHotkeyHint,
  toastPosition,
  toastVisibleCount,
  type HintPhase,
} from "@/components/ui/toast-layer"
import { useMediaQuery } from "@/hooks/use-media-query"
import { BRANCH_CLOSED_SESSION_MESSAGE } from "@/lib/branches/branch-open"

/** Modül düzeyinde: sonner kısayol dinleyicisini `hotkey` kimliği değiştikçe yeniden kurar. */
const TOASTER_HOTKEY = [...TOAST_HOTKEY]

/**
 * Aynı anda yalnız bir tanesi görünen toast başlıkları (#1345): kapalı-şube kurtarma
 * kilidi yeniden kurulunca bekletilen her çağrı aynı metinle reddedilir.
 */
const SINGLETON_TOAST_TITLES = [BRANCH_CLOSED_SESSION_MESSAGE]

/**
 * Telefonda üst yerleşim payı (#1208). sonner `mobileOffset`i yalnız <600 px'te
 * okur; verilmeyen kenarlar sonner varsayılanında (16px) kalır, alt kenarı
 * `globals.css` zaten `!important` ile ezer. 600-1023 px'te aynı pay `offset` ile verilir (#1334).
 */
const TOASTER_TOP_OFFSET = { top: `calc(${TOAST_TOP_OFFSET_PX}px + env(safe-area-inset-top))` } satisfies ToasterProps["offset"]
const TOASTER_MOBILE_OFFSET: ToasterProps["mobileOffset"] = TOASTER_TOP_OFFSET

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const modalOpen = useModalOpen()
  const rightSheetOpen = useModalSideOpen("right")
  const bottomSheetOpen = useModalSideOpen("bottom")
  const belowDesktop = useMediaQuery(TOAST_TOP_WHEN_MODAL_QUERY)
  const finePointer = useMediaQuery(TOAST_HINT_POINTER_QUERY)
  const wideEnough = useMediaQuery(TOAST_HINT_MIN_WIDTH_QUERY)
  const { toasts } = useSonner()
  const position = toastPosition({ modalOpen, belowDesktop, rightSheetOpen, bottomSheetOpen })

  // Toast patlaması yok (#1345): tekil başlıklı toast'ın yalnız ilki kalır.
  React.useEffect(() => {
    for (const id of duplicateToastIds(toasts, SINGLETON_TOAST_TITLES)) toast.dismiss(id)
  }, [toasts])

  // Duyuru modal oturumu başına bir kez (#1318): evre render sırasında türetilir.
  const [phase, setPhase] = React.useState<HintPhase>("idle")
  const nextPhase = nextHintPhase(phase, { modalOpen, toastCount: toasts.length, finePointer })
  if (nextPhase !== phase) setPhase(nextPhase)
  const showKbdHint = modalOpen && toasts.length > 0 && finePointer && wideEnough

  return (
    <>
      <Sonner
        theme={theme as ToasterProps["theme"]}
        // <1024px'te açık Dialog/Sheet'in alt çubuğu ve alt nav toast'la aynı
        // bantta durur (#1208, #1289): modal açıkken toast'lar üste taşınır;
        // ≥1024px'te Sheet kenarına göre köşe (#1318, #1332).
        position={position}
        // Üst şeritte tek toast (#1454): yığın şeridi aşardı.
        visibleToasts={toastVisibleCount({ modalOpen, belowDesktop })}
        mobileOffset={TOASTER_MOBILE_OFFSET}
        offset={TOASTER_TOP_OFFSET}
        hotkey={TOASTER_HOTKEY}
        containerAriaLabel="Bildirimler"
        closeButton
        className="toaster group"
        icons={{
          success: (
            <CircleCheckIcon className="size-4" />
          ),
          info: (
            <InfoIcon className="size-4" />
          ),
          warning: (
            <TriangleAlertIcon className="size-4" />
          ),
          error: (
            <OctagonXIcon className="size-4" />
          ),
          loading: (
            <Loader2Icon className="size-4 animate-spin" />
          ),
          close: <XIcon className="size-3" aria-hidden="true" />,
        }}
        style={
          {
            "--normal-bg": "var(--popover)",
            "--normal-text": "var(--popover-foreground)",
            "--normal-border": "var(--border)",
            "--border-radius": "var(--radius)",
            "--width": `${TOAST_WIDTH_PX}px`,
          } as React.CSSProperties
        }
        toastOptions={{
          closeButtonAriaLabel: "Bildirimi kapat",
          classNames: {
            toast: "cn-toast",
            title: "cn-toast-title",
            description: "cn-toast-description",
            actionButton: "cn-toast-action",
            closeButton: "cn-toast-close",
          },
        }}
        {...props}
      />
      <ToastFocusBridge />
      {/* `aria-live` açık: Radix `hideOthers` yalnız `[aria-live]` düğümlerini aria-hidden dışında bırakır. */}
      <span className="sr-only" aria-live="polite" data-slot="toast-hotkey-hint">
        {toastHotkeyHint(phase)}
      </span>
      {showKbdHint ? (
        <span
          aria-hidden="true"
          data-slot="toast-hotkey-kbd"
          className="pointer-events-none fixed z-[2147483647] inline-flex items-center gap-1.5 rounded-md border border-border bg-popover px-1.5 py-1 text-xs text-muted-foreground"
          style={toastHintAnchor(position)}
        >
          <KbdGroup>
            <Kbd>Alt</Kbd>
            <Kbd>T</Kbd>
          </KbdGroup>
          bildirime git
        </span>
      ) : null}
    </>
  )
}

export { Toaster }
