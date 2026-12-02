"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, useSonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon, XIcon } from "lucide-react"

import { useModalOpen } from "@/components/ui/modal-presence"
import { ToastFocusBridge } from "@/components/ui/toast-focus-bridge"
import { TOAST_HOTKEY, TOAST_TOP_WHEN_MODAL_QUERY, toastHotkeyHint } from "@/components/ui/toast-layer"

/** Modül düzeyinde: sonner kısayol dinleyicisini `hotkey` kimliği değiştikçe yeniden kurar. */
const TOASTER_HOTKEY = [...TOAST_HOTKEY]

/**
 * Telefonda üst yerleşim payı (#1208). sonner `mobileOffset`i yalnız <600 px'te
 * okur; verilmeyen kenarlar sonner varsayılanında (16px) kalır, alt kenarı
 * `globals.css` zaten `!important` ile ezer. 600-1023 px'te üst pay sonner'ın
 * varsayılan `--offset-top`ıdır (24px).
 */
const TOASTER_MOBILE_OFFSET: ToasterProps["mobileOffset"] = { top: "calc(12px + env(safe-area-inset-top))" }

function subscribeBelowDesktop(onChange: () => void) {
  const query = window.matchMedia(TOAST_TOP_WHEN_MODAL_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}
const isBelowDesktop = () => window.matchMedia(TOAST_TOP_WHEN_MODAL_QUERY).matches
const isBelowDesktopOnServer = () => false

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const modalOpen = useModalOpen()
  const belowDesktop = React.useSyncExternalStore(subscribeBelowDesktop, isBelowDesktop, isBelowDesktopOnServer)
  const { toasts } = useSonner()

  return (
    <>
      <Sonner
        theme={theme as ToasterProps["theme"]}
        // <1024px'te açık Dialog/Sheet'in alt çubuğu ve alt nav toast'la aynı
        // bantta durur (#1208, #1289): modal açıkken toast'lar üste taşınır.
        position={modalOpen && belowDesktop ? "top-center" : "bottom-right"}
        mobileOffset={TOASTER_MOBILE_OFFSET}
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
        {toastHotkeyHint(modalOpen, toasts.length)}
      </span>
    </>
  )
}

export { Toaster }
