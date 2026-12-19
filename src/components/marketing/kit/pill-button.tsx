"use client"

import Link from "next/link"
import type { MouseEvent, ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { trackCta, type CtaTrack } from "./cta-track"
import styles from "./kit.module.css"

export type PillSize = "md" | "lg" | "hero" | "nav"
export type PillTone = "primary" | "on-gradient"

const SIZE_CLASS: Record<PillSize, string> = {
  md: styles.pillMd,
  lg: styles.pillLg,
  hero: styles.pillHero,
  nav: styles.pillNav,
}

export type PillButtonProps = {
  href?: string
  size?: PillSize
  /** `on-gradient`: kobalt degrade üstünde beyaz düğme (hero). */
  tone?: PillTone
  track?: CtaTrack
  onClick?: (event: MouseEvent<HTMLElement>) => void
  type?: "button" | "submit"
  disabled?: boolean
  fullWidth?: boolean
  className?: string
  children: ReactNode
}

/** Mavi hap düğme (e-santral `.d-blue`): md 44px, lg 48px, hero 56px, nav 44px. */
export function PillButton({
  href,
  size = "md",
  tone = "primary",
  track,
  onClick,
  type = "button",
  disabled,
  fullWidth,
  className,
  children,
}: PillButtonProps) {
  const classes = cn(styles.pill, SIZE_CLASS[size], tone === "on-gradient" && styles.pillOnGradient, fullWidth && styles.full, className)
  const handleClick = (event: MouseEvent<HTMLElement>) => {
    if (track) trackCta(track)
    onClick?.(event)
  }

  if (href) {
    return (
      <Button asChild variant="default" className={classes}>
        <Link href={href} onClick={handleClick}>
          {children}
        </Link>
      </Button>
    )
  }

  return (
    <Button type={type} variant="default" disabled={disabled} className={classes} onClick={handleClick}>
      {children}
    </Button>
  )
}
