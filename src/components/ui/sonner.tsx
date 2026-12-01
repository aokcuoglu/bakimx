"use client"

import * as React from "react"
import { useTheme } from "next-themes"
import { Toaster as Sonner, type ToasterProps } from "sonner"
import { CircleCheckIcon, InfoIcon, TriangleAlertIcon, OctagonXIcon, Loader2Icon, XIcon } from "lucide-react"

import { useModalOpen } from "@/components/ui/modal-presence"
import { ToastFocusBridge } from "@/components/ui/toast-focus-bridge"
import { TOAST_HOTKEY } from "@/components/ui/toast-layer"

/** Modül düzeyinde: sonner kısayol dinleyicisini `hotkey` kimliği değiştikçe yeniden kurar. */
const TOASTER_HOTKEY = [...TOAST_HOTKEY]

/**
 * Telefonda üst yerleşim payı (#1208). sonner `mobileOffset`i yalnız <600 px'te
 * okur; verilmeyen kenarlar sonner varsayılanında (16px) kalır, alt kenarı
 * `globals.css` zaten `!important` ile ezer.
 */
const TOASTER_MOBILE_OFFSET: ToasterProps["mobileOffset"] = { top: "calc(12px + env(safe-area-inset-top))" }

/** sonner'ın mobil kırılımıyla aynı sorgu (`styles.css`: `max-width: 600px`). */
const NARROW_QUERY = "(max-width: 600px)"

function subscribeNarrow(onChange: () => void) {
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener("change", onChange)
  return () => query.removeEventListener("change", onChange)
}
const isNarrow = () => window.matchMedia(NARROW_QUERY).matches
const isNarrowOnServer = () => false

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = "system" } = useTheme()
  const modalOpen = useModalOpen()
  const narrow = React.useSyncExternalStore(subscribeNarrow, isNarrow, isNarrowOnServer)

  return (
    <>
      <Sonner
        theme={theme as ToasterProps["theme"]}
        // Telefonda açık Dialog/Sheet'in alt çubuğu toast'la aynı bantta durur
        // (#1208): modal açıkken toast'lar üste taşınır.
        position={modalOpen && narrow ? "top-center" : "bottom-right"}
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
    </>
  )
}

export { Toaster }
