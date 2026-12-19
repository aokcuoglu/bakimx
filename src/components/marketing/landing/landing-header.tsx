import Link from "next/link"
import { cn } from "@/lib/utils"
import { PillButton } from "../kit/pill-button"
import { Wordmark } from "../kit/wordmark"
import { CTA, NAV } from "./content"
import { SignupTrigger } from "./signup-dialog"
import styles from "./site-header.module.css"

/**
 * Yapışkan buzlu üst bant (e-santral `.top`). Mobil menü kaynakta da yok.
 *
 * (site) layout'unda `SiteHeader` üzerinden bir kez render edilir (#798).
 * Ana sayfada çapalar sayfa içinde kayar; ana sayfa dışında (`anchorBase="/"`)
 * aynı bölümlere `<Link>` ile istemci geçişi yapar, wordmark köke döner.
 * Telefonda (≤640px) bantta tek hap görünür: `mobileAction="login"` (varsayılan)
 * "Giriş yap"ı gösterir; `/login` kendine link vermesin diye `"trial"` geçer (#807).
 */
export function LandingHeader({
  anchorBase = "",
  mobileAction = "login",
  overlay = false,
  hidden = false,
  overHero = true,
}: {
  anchorBase?: "" | "/"
  mobileAction?: "login" | "trial"
  /** Ana sayfa: bant içeriğin üstüne biner (akıştan çıkar), koyu buzlu hap. */
  overlay?: boolean
  /** Overlay iken aşağı kaydırma: bant yukarı kayıp gizlenir. */
  hidden?: boolean
  /** Overlay iken bant hero'nun üstünde: "Ücretsiz deneyin" beyaz dolgu, aksi halde mavi. */
  overHero?: boolean
}) {
  const mobileLogin = mobileAction === "login"
  return (
    <header data-over-hero={overlay ? String(overHero) : undefined} className={cn(styles.top, overlay && styles.overlay, overlay && hidden && styles.hidden)}>
      <div className={styles.topIn}>
        <div className={styles.brand}>
        <Wordmark variant="header" href={anchorBase ? "/" : "#hero"} tone={overlay ? "on-gradient" : "default"} />
        <nav className={styles.nav} aria-label="Ana menü">
          {NAV.map((item) =>
            anchorBase ? (
              <Link key={item.id} href={`${anchorBase}#${item.id}`}>
                {item.label}
              </Link>
            ) : (
              <a key={item.id} href={`#${item.id}`}>
                {item.label}
              </a>
            ),
          )}
        </nav>
        </div>
        {/*
          /login istek anında üretilir; varsayılan Link onu önceden yüklemez ve
          tıklama sunucuyu bekler. Bant her sayfada göründüğü için tam önceden
          yüklenir (anonim ziyaretçide DB sorgusu yok). Ölçüm (#798, yerel prod):
          prefetch ~75–90 ms, varsayılan ~140 ms, loading.tsx ~850 ms — React'in
          Suspense gösterim eşiği geçişi uzatıyor, eklemeyin. Telefonda metin
          bağlantısı gizlidir, görünen "Giriş yap" hapıdır (PillButton prefetch
          prop'u taşımaz; varsayılan Link davranışı). "Ücretsiz
          deneyin" kayıt penceresini açar (#783); sağlayıcısı (site) layout'unda.
        */}
        <div className={styles.acts}>
          <Link className={styles.login} href="/login" prefetch>
            {CTA.login}
          </Link>
          {mobileLogin && (
            <PillButton href="/login" size="nav" className={styles.loginPill}>
              {CTA.login}
            </PillButton>
          )}
          <span className={mobileLogin ? styles.trialNav : styles.trialNavPlain}>
            <SignupTrigger variant="nav" tone={overlay && overHero ? "on-gradient" : "primary"} location="header">
              {CTA.trial}
            </SignupTrigger>
          </span>
        </div>
      </div>
    </header>
  )
}
