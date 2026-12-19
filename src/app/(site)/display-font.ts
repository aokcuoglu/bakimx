import localFont from "next/font/local";

// Plus Jakarta Sans 800 italik: yalnız ana sayfanın büyük başlıkları (#1531).
// Kök layout'ta değil, sayfa kapsamında kurulur; böylece preload yalnız `/`
// yanıtına eklenir, uygulama ve /login bu baytı indirmez. Bileşen değil rota
// dosyası: bun testleri next/font'u çalıştıramaz.
export const displayFont = localFont({
  src: "../fonts/PlusJakartaSans-Italic-Display.subset.woff2",
  weight: "700 800",
  style: "italic",
  display: "swap",
  variable: "--font-jakarta",
  adjustFontFallback: false,
});
