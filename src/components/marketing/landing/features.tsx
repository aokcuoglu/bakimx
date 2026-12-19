import { Reveal } from "@/components/shared/reveal"
import { cn } from "@/lib/utils"
import { DISPLAY_HEAD } from "../kit/display"
import { FeatureTile } from "../kit/feature-tile"
import { Wordmark } from "../kit/wordmark"
import { FEATURE_TILES, FEATURES } from "./content"
import { FeatureIcon } from "./feature-icons"
import styles from "./landing.module.css"

const STAGGER_MS = 60
const STAGGER_MAX = 5

/** "BakımX diğer özellikleri" — gri kutular (e-santral `.tiles`). */
export function Features() {
  return (
    <section id="ozellikler" className={styles.sec} aria-labelledby="ozellikler-t">
      <div className={styles.wrap}>
        <h2 id="ozellikler-t" className={cn(styles.title, DISPLAY_HEAD)}>
          <Wordmark variant="inline" /> {FEATURES.titleAfterMark}
        </h2>
        <div className={styles.tiles}>
          {FEATURE_TILES.map((tile, i) => (
            <Reveal key={tile.title} deferred delay={Math.min(i, STAGGER_MAX) * STAGGER_MS}>
              <FeatureTile icon={<FeatureIcon name={tile.icon} />} title={tile.title}>
                {tile.text}
              </FeatureTile>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  )
}
