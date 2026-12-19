import { Reveal } from "@/components/shared/reveal"
import { PriceBlock } from "../kit/price-block"
import { AddonPriceList } from "../kit/addon-price-list"
import { getPublicAddonOffers } from "@/lib/plans-catalog"
import { CTA, PRICE, PRICE_ADDONS } from "./content"
import { SignupTrigger } from "./signup-dialog"
import styles from "./landing.module.css"

/** Tek paket fiyat (e-santral `#fiyat`). Metin İş 2 (#782) ile content.ts'ten güncellenir. */
export function Price() {
  return (
    <section id="fiyat" className={styles.sec} aria-labelledby="fiyat-t">
      <div className={styles.wrap}>
        <Reveal deferred>
          <PriceBlock
            titleId="fiyat-t"
            title={PRICE.title}
            subtitle={PRICE.subtitle}
            amount={PRICE.amount}
            unit={PRICE.unit}
            items={PRICE.items}
            note={PRICE.note}
            cta={
              <SignupTrigger variant="pill-lg" location="price">
                {CTA.trial}
              </SignupTrigger>
            }
          >
            <AddonPriceList
              titleId="fiyat-ek-t"
              title={PRICE_ADDONS.title}
              lead={PRICE_ADDONS.lead}
              soonLabel={PRICE_ADDONS.soon}
              items={getPublicAddonOffers()}
            />
          </PriceBlock>
        </Reveal>
      </div>
    </section>
  )
}
