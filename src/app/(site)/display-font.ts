import localFont from "next/font/local";

// Plus Jakarta Sans 800 italik: pazarlama büyük başlıkları (#1531).
// Kök layout'ta değil (site) rota grubunda kurulur: preload (site) sayfalarına
// (ana sayfa, /login, /fiyatlar …) eklenir, uygulama (app) sayfalarına eklenmez
// (sahibi kabul etti, #1536 public sayfalarda da kullanacak). Bileşen değil rota
// dosyası: bun testleri next/font'u çalıştıramaz.
export const displayFont = localFont({
  src: "../fonts/PlusJakartaSans-Italic-Display.subset.woff2",
  weight: "700 800",
  style: "italic",
  display: "swap",
  variable: "--font-jakarta",
  adjustFontFallback: false,
});
