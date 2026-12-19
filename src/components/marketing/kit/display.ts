/**
 * Pazarlama büyük başlıkları (#1531): Plus Jakarta Sans 800 italik. Yüz
 * (site) rota grubunda önceden yüklenir (`src/app/(site)/display-font.ts` →
 * `--font-jakarta`, değişken yalnız ana sayfa kökünde tanımlıdır); tanımlı
 * olmayan yerde `font-display` yedek zincire düşer.
 * Yalnız h1/h2 düzeyi: kutu/adım/pencere başlıkları ve fiyat Manrope kalır.
 */
export const DISPLAY_HEAD = "font-display font-extrabold italic tracking-[-0.02em]"
