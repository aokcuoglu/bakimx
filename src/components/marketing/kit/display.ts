/**
 * Pazarlama büyük başlıkları (#1531): Plus Jakarta Sans 800 italik. Yüz yalnız
 * ana sayfada yüklenir (`src/app/(site)/display-font.ts` → `--font-jakarta`);
 * `font-display` yedek zinciri başka sayfada sistem yazısına düşer.
 * Yalnız h1/h2 düzeyi: kutu/adım/pencere başlıkları ve fiyat Manrope kalır.
 */
export const DISPLAY_HEAD = "font-display font-extrabold italic tracking-[-0.02em]"
