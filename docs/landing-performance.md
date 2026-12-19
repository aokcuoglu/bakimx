# Landing ve public rota performansı

Ölçüm aracı, taban (baseline) değerler ve landing'de neyin neden böyle
kurgulandığı. Kaynak: BAK-165.

## Ölçüm nasıl tekrarlanır

`scripts/measure-landing-payload.mjs` bir sayfanın HTML'ini çeker, ilk yüklemede
indirilen `/_next/` script ve stil varlıklarını toplar ve transfer boyutunu
brotli ile ölçer. Tarayıcı gerektirmez, deterministiktir.

```sh
bun run build
bun run start --port 3187 &
MEASURE_BASE_URL=http://127.0.0.1:3187 \
  node scripts/measure-landing-payload.mjs / /oto-servis-programi /is-emri-programi
```

Karşılaştırma yaparken iki koşuyu da **aynı** ortam değişkenleriyle al —
`NEXT_PUBLIC_ANALYTICS_ENABLED` açıkken paket bir miktar büyür, öncesi/sonrası
farklı bayraklarla ölçülürse fark anlamsızlaşır.

## Taban değerler

`origin/dev` @ `2ce3555`, `NEXT_PUBLIC_ANALYTICS_ENABLED` ayarsız:

| Rota | JS (br) | HTML (gzip) | CSS (br) |
|---|---|---|---|
| `/` | 347.2 kB → **241.0 kB** | 26.3 kB → 34.2 kB | 24.2 kB → 24.4 kB |
| `/oto-servis-programi` | 339.8 kB → **219.6 kB** | 16.0 kB → 17.7 kB | 24.2 kB → 24.4 kB |
| `/is-emri-programi` | 339.8 kB → **219.6 kB** | 15.0 kB → 16.8 kB | 24.2 kB → 24.4 kB |

HTML'in büyümesi beklenen bir takastır, kayıp değil: istemci sınırı aşağı indiği
için section içerikleri artık RSC yükünde taşınıyor. `/` için toplam transfer
397.7 kB → 299.6 kB (**−%24.7**).

## Landing'de neden framer-motion yok

En pahalı bulgu boyut değildi. `motion` bileşenleri `initial` değerlerini sunucu
HTML'ine satır içi `opacity:0` olarak basıyordu; `/` yanıtında böyle **70**
eleman vardı ve **LCP adayı `<h1>` de bunlardan biriydi**. Yani en büyük içerik
ögesinin boyanması framer-motion inip hidrasyon bitene kadar bekliyordu.

Ölçüm, landing'in tüm framer-motion kullanımının iki desende toplandığını
gösterdi — girişte bir kez oynayan `animate` ve görünüm alanına girince oynayan
`whileInView`. Karşılıkları:

- **Giriş** → `.enter-up` / `.enter-pop` (`globals.css`). Saf CSS, JS yok.
- **Kaydırmayla beliriş** → `components/shared/reveal.tsx` + `[data-reveal]`
  kuralları. Tek iş bir IntersectionObserver.
- **Tarama çizgisi** (`RuhsatDemoSection`) → `.ruhsat-scan-line` keyframe'i.
  Landing'de framer-motion'a duyulan tek gerçek özellik buydu.

Sonuç: `/` yanıtında satır içi `opacity:0` sayısı **70 → 0**.

`framer-motion` bağımlılık olarak DURUYOR — auth formları, `photo-lightbox` ve
`purchase-wizard` kullanıyor. Landing'e geri sızmasın: yeni bir section'da
animasyon gerekiyorsa önce yukarıdaki üç yardımcıya bak.

## Gizli kalma riski ve iki kaçış yolu

`Reveal` gizliliği (`data-reveal="pending"`) **sunucuda** basar — istemcide
sonradan eklemek SSR çıktısı zaten boyanmış olduğu için her kartta titreme
bırakırdı. Bu yüzden içeriğin gözlemci hiç çalışmadığında da görünmesi gerekir;
iki kaçış yolu da JS gerektirmez:

1. **Hareket azaltma tercihi** — kurallar `prefers-reduced-motion: no-preference`
   içinde, `reduce` tercihinde hiç eşleşmez.
2. **JS kapalı** — `layout.tsx` bir `<noscript>` kuralıyla gizliliği geri alır.
   Kural `<head>`te stylesheet bağlantısından SONRA basılır; seçici özgüllüğü
   aynı olduğu için kaynak sırası belirleyicidir, sıra bozulursa kural ezilmez.

## Landing kaydırma efekti (#1540)

- `Reveal deferred`: SSR çıktısı hiçbir şeyi gizlemez; gizlilik (`data-reveal="pending"`)
  hidrasyondan sonra yalnız ilk ekranın altındaki ögeye JS ile verilir. 500 ms,
  `cubic-bezier(.22,1,.36,1)`, 16px yukarı + solma. Kart ızgarasında (özellikler)
  60 ms'lik kademe, en çok 5 adım.
- Hero telefonu: saf CSS scroll-driven animasyon (`animation-timeline: scroll()`,
  `@supports` + `no-preference` içinde), 0 → 100svh boyunca 48px aşağı kayar
  (sayfadan geç kalır; alt kenar overflow ile kesilir). Aynı işi `translate`
  özelliğiyle yapmak yükleme sırasında 0.2 CLS üretti — `transform` kullan.
- Ölçüm (prod build, 5 koşu medyanı): 390x844 LCP 48 ms / CLS 0.0072; 1440x900
  LCP 60 ms / CLS 0.0034 (#1531 tabanı: 52/60 ms, 0.007/0.003).

## Asistan paneli talep üzerine iner

`site-assistant.tsx` paneli `next/dynamic` ile ayırır. Panel zaten yalnız `open`
iken render ediliyordu ama statik `import` onu her sayfanın ilk yüküne
sokuyordu; canlı sohbet doğrulaması üzerinden **`zod` da** (51.4 kB br) bu yolla
giriyordu.

Dikkat: bunu tek başına yapmak yetmedi. `HeroAskBar` (#929'da silindi) yalnızca
`ASSISTANT_PANEL_ID` sabiti için `assistant-panel.tsx`i statik import ediyordu ve
ikinci bir yol açık bırakıyordu. Sabit artık `assistant-bridge.ts`te — köprü
ikisinin de bağımlılıksız ortak zemini. **Panelden landing'e sabit/tip
sızdırmayın; paylaşılan şey köprüye girer.**

## Jakarta başlık yüzü ve preload kapsamı (#1531)

Ana sayfa büyük başlıkları Plus Jakarta Sans 800 italik (`font-display`,
`DISPLAY_HEAD`). Yüz `src/app/(site)/display-font.ts` içinde, kök layout'ta
değil, `/` sayfa kapsamında kurulur ve `preload: false` yoktur (başlık LCP
yolunda). Ölçüm (prod build, `next start`, `scripts/measure-landing-payload.mjs`):

| | Önce | Sonra |
|---|---|---|
| `/` HTML (raw / gzip) | 101.3 kB / 16.7 kB | 102.3 kB / 16.9 kB |
| `/` JS (br) | 311.7 kB | 311.9 kB |
| `/` CSS (br) | 33.3 kB | 33.4 kB |
| `/login` HTML (raw) | 31.0 kB | 31.0 kB |

LCP (headless Chrome, 5 çalıştırma medyanı, yerel; LCP öğesi iki durumda da `IMG`):

| Görünüm | LCP önce | LCP sonra | CLS önce | CLS sonra |
|---|---|---|---|---|
| 390x844 | 56 ms | 56 ms | 0.048 | 0.007 |
| 1440x900 | 40 ms | 60 ms | 0.022 | 0.003 |

Hero fotoğrafı arka planı şeffaf bir dekupedir (`eller-telefon-dekupe.webp`,
57.9 kB; eski opak dosya 57.6 kB, `scripts/assets/cutout-hero-photo.ts` ile
yeniden üretilir). `HeroFit`'in hidrasyon öncesi `--text` varsayılanları
(masaüstü 394px, telefon 390px; üst bant hero'nun üstüne bindiği için bant yüksekliğini de içerir) yalnız ölçülen görünümlerde (390x844, 1440x900)
tam tutar; başka genişlikte ilk boyamada hafif kayma olabilir, hidrasyondan sonra
`HeroFit` gerçek yüksekliği yazar.

**Bulgu ve karar:** Next/Turbopack font preload'unu sayfa başına değil `(site)`
rota grubu başına yayar: Jakarta `<link rel="preload">` ana sayfaya ek olarak
`(site)` altındaki tüm sayfalarda (`/login`, `/fiyatlar`, `/demo`, `/blog` …)
görünür; uygulama (`(app)`) sayfalarında yoktur
(`.next/server/next-font-manifest.json`). Dosya 23 kB'tır. Sahibi bu kapsamı
KABUL ETTİ (19-12): #1536 aynı yüzü public sayfalarda da kullanacak, yalnız
`/`ye daraltmak rota yapısını değiştirmeyi gerektirirdi.
