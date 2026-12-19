import Image from "next/image"
import { cn } from "@/lib/utils"
import { AppMockup } from "./app-mockup"
import { CallbackTrigger } from "./callback-dialog"
import { CTA, HERO } from "./content"
import { HeroFit } from "./hero-fit"
import { DISPLAY_HEAD } from "../kit/display"
import { SignupTrigger } from "./signup-dialog"
import styles from "./landing.module.css"

/**
 * İlk ekran (e-santral `.d-hero`). Başlık ve CTA'lar sunucuda render edilir ve
 * asla gizli başlamaz (LCP — docs/landing-performance.md). Eldeki telefon
 * fotoğrafı ilk ekranda yüklenir.
 */
export function Hero() {
  return (
    <section id="hero" className={cn(styles.hero, "hero-gradient")} aria-labelledby="hero-title" data-hero>
      <div className={styles.heroIn} data-hero-text>
        <h1 id="hero-title" className={cn(styles.heroTitle, DISPLAY_HEAD)}>
          {HERO.title[0]}
          {/* <br> sonrasındaki boşluk görünmez ama metinde satırları ayırır (#780). */}
          <br /> {HERO.title[1]}
        </h1>
        <p className={styles.heroSub}>{HERO.subtitle}</p>
        <div className={styles.cta}>
          <SignupTrigger variant="pill-hero" tone="on-gradient" location="hero_primary">
            {CTA.trial}
          </SignupTrigger>
          <CallbackTrigger variant="text" tone="on-gradient" location="hero_secondary">
            {CTA.callback}
          </CallbackTrigger>
        </div>
      </div>
      <div className={styles.hand} data-hand>
        <div className={styles.handStage}>
          <div className={styles.handScreen} data-hand-screen>
            <AppMockup />
          </div>
          <Image
            className={styles.handImg}
            src={HERO.image.src}
            alt={HERO.image.alt}
            width={HERO.image.width}
            height={HERO.image.height}
            loading="eager"
            fetchPriority="high"
            sizes="(max-width: 640px) 200vw, 100vw"
          />
        </div>
      </div>
      <HeroFit />
    </section>
  )
}
