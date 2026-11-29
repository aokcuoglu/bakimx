import type { PublicAddonOffer } from "@/lib/plans-catalog"
import styles from "./kit.module.css"

export type AddonPriceListProps = {
  titleId: string
  title: string
  lead: string
  items: readonly PublicAddonOffer[]
  soonLabel: string
}

/** Fiyat kutusunun altındaki "Ek özellikler" listesi (#1054). Metinler katalogdan gelir. */
export function AddonPriceList({ titleId, title, lead, items, soonLabel }: AddonPriceListProps) {
  return (
    <div className={styles.addons}>
      <h3 id={titleId} className={styles.addonsTitle}>
        {title}
      </h3>
      <p className={styles.addonsLead}>{lead}</p>
      <ul className={styles.addonList} aria-labelledby={titleId}>
        {items.map((item) => (
          <li key={item.key} className={styles.addonRow}>
            <div className={styles.addonText}>
              <span className={styles.addonName}>{item.name}</span>
              <span className={styles.addonDesc}>{item.description}</span>
              {item.includedUsage && item.includedUsage !== item.unitLabel && <span className={styles.addonDesc}>{item.includedUsage}</span>}
            </div>
            {item.live ? (
              <span className={styles.addonPrice}>
                {item.monthlyLabel}
                {item.unitLabel && <span className={styles.addonUnit}>{item.unitLabel}</span>}
              </span>
            ) : (
              <span className={styles.addonSoon}>{soonLabel}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}
