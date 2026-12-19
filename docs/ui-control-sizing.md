# UI kontrol boyutları

Kaynak: e-santral.com/bakimx kalıbı (`docs/design-pattern-esantral.md`),
kullanıcı kararı 22 Kasım 2026. **Telefonda iOS dokunma ölçüsü, `md` (768px) ve
üstü masaüstü veri ekranlarında kompakt ölçü.** Tek kırılım `md`'dir.

## Matris

| Kontrol | Telefon | Masaüstü (md+) | Not |
| --- | --- | --- | --- |
| Button `default` | 44px | 36px | 12px köşe (`--control-radius`), GetirBakım paneliyle aynı; gölge yok, 500 ağırlık, 17px / 15px metin (#1530) |
| Button `sm` | 36px | 32px | 15px / 14px metin |
| Button `lg` | 50px | 44px | e-santral `.d-blue.big` |
| Button `xl` | 52px | 48px | |
| Button `xs` / `compact` | 32px | 28px | yoğun tablo ve araç çubuğu; 8px köşe (`rounded-md`) |
| Button `icon` / `icon-sm` / `icon-lg` | 44 / 36 / 50px | 36 / 32 / 44px | 12px köşeli kare (yüzen FAB çağrı yerinde `rounded-full`, gerekçeli istisna) |
| Button `icon-xs` / `icon-compact` | 32px | 28px | 8px köşe (`rounded-md`) |
| Button `toolbar` | 36px | 32px | `sm` boyu, ikon-metin arası 8px — araç çubuğu |
| Button `inline` | metin boyu | metin boyu | satır içi bağlantı / eylem (#889): dolgu ve yükseklik yok, yazı boyutu ve satır yüksekliği çevreden (`text-[length:inherit]`); boyutu ata öğe ya da çocuk `<span>` verir |
| Button `row` | en az 44px | en az 36px | çok satırlı liste satırı, seçenek kartı, bırakma alanı (#889): sola hizalı, metin kırılır, `px-3 py-2.5`, 8px köşe (`rounded-md`), 15 / 14px metin; genişliği çağrı yeri verir (`w-full`, `flex-1 min-w-0`) |
| Button `tile` | içerik | içerik | görsel küçük resmi / fotoğraf ekle karosu (#889): dolgusuz, `flex-col`, taşanı kırpar, 8px köşe; oranı çağrı yeri verir (`aspect-square w-full`) |
| Button `kiosk` | en az 96px | en az 96px | teknisyen iş ekranı kutucuğu (#1036): `flex-col`, ikon (24px) üstte, 15 / 14px etiket altta, 10px köşe (`rounded-lg`); eldivenli tek dokunuş için tek ölçek, genişliği çağrı yeri verir (`w-full`) |
| Button `dock` | en az 44px | en az 36px | yapışkan işlem şeridi düğmesi (#1143): `flex-col`, ikon (20px) üstte, 14 / 12px kısa etiket altta, 8px köşe (`rounded-md`), yatay dolgu 4px — dar telefonda dört düğme yan yana; genişliği çağrı yeri verir |
| Input / InputGroup `default` | 44px | 36px | 12px köşe (`--control-radius`, tek ölçek), 17px / 15px metin — her form, diyalog ve arama alanı |
| Input / InputGroup `sm` | 36px | 32px | köşe ve metin `default` ile aynı — yoğun filtre araç çubuğu, tablo başlığı süzgeci |
| Input / InputGroup `compact` | 32px | 28px | 16px / 14px metin (`--control-fs-field-xs`) — tablo satırı içi düzenleyici |
| Input / InputGroup `lg` | 50px | 44px | köşe ve metin `default` ile aynı — tek başına duran büyük giriş (plaka, teslim kodu) |
| Select `default` / `sm` / `compact` | 44 / 36 / 32px | 36 / 32 / 28px | |
| `ToggleGroup` / `Toggle` `size="control"` | 44px | 36px | öğe yüksekliği; ray kendi dolgusunu ekler |
| `ToggleGroupItem` `size="row"` | en az 44px | en az 36px | seçenek kartı (ikon + başlık + açıklama, #889): Button `row` ile aynı ölçü |
| `Tabs` — `TabsList size="control"` (segment) | 44px | 36px | trigger yüksekliği; şerit `h-auto`; seçili tetikleyici gri rayda beyaz kart (`bg-card`, koyuda `bg-input/30` — Toggle `segment` ile aynı, #854) |
| `Tabs` — `TabsList variant="line" size="control"` | 44px | 36px | sayfa sekmesi (#854): şerit `h-auto`, metin `--control-fs` (17 / 15px), yatay dolgu 12px; seçili sekme dolgusuz, mürekkep metin (`text-foreground`) + 2px mürekkep alt çizgi (`after:bg-foreground`) — GetirBakım paneli `tabs.tsx` `line` gibi (sahip kararı 19-12, #1542; e-santral'in mavi seçili sekmesinin yerine) |
| Tablo (`ui/table.tsx`) | başlık 40px | başlık 40px | GetirBakım paneli `table.tsx` ile aynı (#1542): başlık `h-10` `font-medium` `text-foreground` (kalın değil, gri değil), hücre `p-2`, satır hover `bg-muted/50`; zebra (`even:`) yok; sayılar çağrı yerinde `text-right tabular-nums`; tablo her zaman bir kartın (`bg-card`) içinde durur |
| Textarea | `min-h-16` | `min-h-16` | 12px köşe (`--control-radius`) |
| `Accordion` `default` / `card` / `disclosure` | tetikleyici en az 44px | en az 36px | görünüm kökte `variant` (#926): `default` alt çizgili liste (SSS), başlık hover'da altı çizilir (`hover:underline`, GetirBakım paneli `accordion.tsx` gibi — #1542, #926'daki "alt çizgi yok" kararını tersine çevirir; pazarlama SSS'i `kit.module.css` ile kendi hover'ını korur); `card` her öğe ayrı 16.8px kart, GetirBakım paneli gibi kenarlıksız — `ui/card.tsx`'in ince halkası (`rounded-xl bg-card ring-1 ring-foreground/10`, #1541), tetikleyici `px-4 py-3` ve kartın köşesi (16.8px), durum tonu halka rengiyle (`ring-warning/30`); `disclosure` kart görünümlü tek açılır başlık (`bg-card`, Card halkası, koyu ok), içerik kartın altında akar |

**Hover yüzeyi (#1542):** `--muted` sayfa zeminiyle (`--background`, #f5f7fb)
aynı tondadır. `hover:bg-muted(/N)` yalnız beyaz yüzeyde (`bg-card`, popover)
görünür; gri zeminde duran satır ya da bağlantı kartı ya kart yüzeyine alınır
(`bg-card` + `hover:bg-muted/60`) ya da `hover:bg-secondary` + `foreground`
metin alır (aynı literalde `text-muted-foreground` varsa `-strong` tonu —
`theme-tokens.test.ts`). Yatay kaydırmalı tablodaki `sticky` hücrenin hover'ı
opaktır: `group-hover:bg-[color-mix(in_oklab,var(--muted)_60%,var(--card))]`
(yarı saydam `bg-muted/60` arkadan kayan içeriği gösterir). Aynı varyant
zincirinde iki `hover:bg-*` yazılmaz (biri ölüdür). Kapı:
`src/lib/hover-surface.test.ts`.

**Input / InputGroup `size`** `--control-h`, `--control-fs` ve `--field-px`
değişkenlerini öğenin kendisinde yeniden bağlar; taban sınıflar aynı kalır.
`InputGroup` bağlamayı grup üzerinde yaptığı için içindeki `InputGroupInput`
yüksekliği, metni ve dolguyu gruptan miras alır (kendi `size` prop'u yoktur);
`InputGroupButton` grubun `--control-h`'inden 4px kısadır (#925): md+
32 / 28 / 24px, telefonda 40 / 32 / 28px (`lg` 46px) — `sm` / `compact`
grupta da kutudan taşmaz.
`ComboboxInput` aynı `size`'ı `InputGroup`'a geçirir. `PartSearchInput`,
`PartAttributeField` ve `FilterSelect` da `size` alır (kalem satırında
`compact`, yoğun filtre çubuğunda `sm`).

**Autocomplete eklentili grupta:** `AutocompleteInput` bir `InputGroup` içinde
eklentiyle (🔍 / X, SKU çipi) duruyorsa kap `AutocompleteInputGroup`'tur
(Base UI `Autocomplete.InputGroup` + `InputGroup`). Popup girdiye değil kutuya
çapalanır, liste kutunun tam genişliğinde ve hizasında açılır; düz
`InputGroup`'ta eklenti genişliği kadar dar kalıyordu.
`src/components/ui/input-group-contract.test.ts` bekçiliyor.

**Combobox çapası (#887):** `ComboboxInput`'un kabı da aynı yoldur (Base UI
`Combobox.InputGroup` + `InputGroup`); liste kutunun sol kenarında başlar ve
kutu genişliğinde biter. Popup genişliği yalnız `--anchor-width`'tir, girdi
çapasını telafi eden `+--spacing(7)` yoktur. Gruba basmak girdiyi odaklar ve
listeyi açar; girdi devre dışıyken açmaz. Chip'li çoklu seçim
(`ComboboxChips`) chip kabına `useComboboxAnchor` ile çapalanır
(`<ComboboxContent anchor={…}>`).
Dar hücredeki alanın listesi (kalem satırında `w-24` birim seçici) kutu
genişliğinde "Santimetre" / "Mililitre"yi sığdırmaz: `<ComboboxContent
minWidth="menu">` listeye en az 14rem verir, ekranda yer yoksa
`--available-width`'e iner (`min-w-[min(--spacing(56),var(--available-width))]`).
Varsayılan (`"anchor"`) kutu genişliğidir (#927).

**Eklenti dolgusu, dar hücre (#887):** satır içi eklentinin olduğu yanda
girdinin dolgusu `--field-px` yerine 6px'tir (`pl-1.5` / `pr-1.5`), öbür yan
`--field-px` kalır. Eklenti kendi boyunda kalır (`shrink-0`), küçülen girdidir
(`min-w-0`); düğme / kbd yanındaki dar boşluk negatif dış boşlukla değil küçük
dolguyla verilir (`mr-[-0.3rem]` eklentiyi kutudan ~5px taşırıyordu). Sığmayan
placeholder ya da değer odak dışında `…` ile biter (`text-ellipsis`). Uzunluğu
veriye bağlı metin eklentisi (parça aramasındaki SKU çipi) girdiyi ezmesin diye
sınırlanır: eklenti `min-w-0 max-w-2/5 shrink`, metni `min-w-0 truncate` ve tam
değer `title`'da. Textarea'lı grup bu kuralın dışındadır (eklentisi blok
hizalıdır).

**Odak halkası** tüm form kontrollerinde aynıdır: `ring-4 ring-ring/20`,
geçersizde `ring-4 ring-destructive/10` (koyu temada `/20`). `InputGroup`
halkayı grupta çizer ve iç denetimin `data-slot`'una bağlı değildir
(`has-[input:focus-visible]`); `InputGroupInput` slot'unu props'tan sonra
yazar.

**Görünüm (`appearance`, #952)** ölçüden bağımsızdır ve kontrolün kendi
prop'udur. `Input`: `ghost` (çerçevesiz saydam; satır hover/odakta çerçeve),
`inline` (metin gibi; odakta dolgu + çerçeve). `InputGroup`: `ghost`, `quiet`
(saydam + soluk metin, hover'da hafif zemin) ve `soft` (hafif dolgulu çip).
Kurallar: görünümü kullanan satır/kap `group/field-row` taşır; varyant sınıfları
taban literalinden SONRA gelir; `data-[appearance=…]:` ile biçimlenmez
(`data-appearance` yalnız QA kancasıdır); çağrı yerinde ata seçicisi
(`[&_input]:…`) ya da `!` kullanılmaz. İleten sarmalayıcılar:
`AutocompleteInputGroup`, `ComboboxInput`, `PartAttributeField`,
`OrderItemUnitCombobox`.

**iOS yakınlaştırması:** iOS Safari 16px altındaki metin girdisine odaklanınca
sayfayı yakınlaştırır. Bu yüzden `compact` girdinin metni telefonda 16px'te
kalır, yalnız md+ 14px'e iner (`--control-fs-field-xs`). `--control-fs-xs`
(telefonda 14px) metin girdisinde kullanılmaz; yalnız Select ve düğme içindir.

`default/sm/lg` Toggle (32px) ve `line` sekme (28px) upstream nova ölçeğidir;
yalnız masaüstü yoğun araç çubuğu ve tablo başlığı içindir. **Telefonda
dokunulan seçici `size="control"` alır** — sekmede `default` (segment) ve `line`
ile; seçenek kartı `size="row"`. Ayrıntı: "Seçici ölçüsü" (#854). İlke: etkileşimli öğe `--control-h`,
şerit/ray `auto` — `order-detail.module.css` `.chip` (araç kabulü bölüm çipi, #911) aynı ilkenin mevcut örneğidir.

Button: sistem fontu, ağırlık 500, harf aralığı −0.01em, düz dolgu (gölge yok).
Renk variant'ları ve Radix `asChild` sözleşmesi korunur.

**Button `variant="field"`** (#889): değer seçen Popover tetikleyicisi (tarih)
girdi gibi görünür — `border-input`, `bg-card`, ağırlık 400, girdinin
köşesi (`--control-radius`, `compoundVariants` ile her boyutta) ve form
kontrollerinin odak / geçersiz halkası (`ring-4 ring-ring/20`,
`ring-4 ring-destructive/10`). Boyu yanındaki girdiyle aynı `size`'dır: yoğun
satırda `compact` (metni compact girdiyle aynı `--control-fs-field-xs`,
telefonda 16px), formda `default`. `DatePicker`, `DateRangePicker` ve
`DateTimePicker` tetikleyicisi `field`'dır. Kalem birimi seçici
(`OrderItemUnitCombobox`) #927'den beri `field` düğmesi değil, `ComboboxInput`
alanıdır (aynı `size`: kalem satırında `compact`, formda `default`).

**Ton variant'ları** (#925): ton çağrı yerinde `className` ile değil variant
ile verilir. `destructive-outline` — ikincil yıkıcı eylem (İptal, Pasif Yap):
outline çerçevesi, `border-destructive/20`, `text-destructive-strong`. `tint` —
birincil tonlu seçili / önerilen eylem: `bg-primary/10`,
`text-primary-strong`. Kart / sayfa / `bg-muted` üstünde açık temada durağan
`/10` 6.06 / 5.46 / 5.59:1, hover `/20` 5.25 / 4.77 / 4.87:1; koyu temada
durağan `/10` 5.67 / 6.28 / 4.67:1 ve hover da `/10` kalır (koyu `/20`
`bg-muted`'da 4.05:1'e iniyor; geçen en yüksek `/12` gözle `/10`'dan
ayrılmıyor). `on-photo` — fotoğraf / kamera katmanı (siyah
zemin) üstünde çerçeveli düğme (`bg-white/10`, `border-white/30`);
`on-photo-ghost` aynı zeminde hayalet düğme.

**Ton variant'ları, dilim 2** (#928): `destructive-ghost` — satır içi yıkıcı
eylem (sil, kaldır, iptal): çerçevesiz, dinlenirken `text-destructive-strong`,
hover `bg-destructive/10`; koyu hover `/20` yoktur (`-strong` metin
`bg-muted`'da AA'nın altına iner). Satır çöp kutusu gibi gri dinlenmesi
gereken yerler `variant="destructive-ghost"` + `className="text-muted-foreground"`
yazar: twMerge variant'ın dinlenme rengini düşürür, `hover:text-destructive-strong`
kalır. `warning-tint` — dikkat isteyen seçim (düşük güvenli OCR önerisi):
`border-warning/40 bg-warning/10 text-warning-strong`; tonlu zeminde ikincil
metin `text-muted-foreground-strong`. `on-photo-scrim` — fotoğraf üstünde
yüzen galeri okları: `bg-black/60` (`on-photo`'nun %10 beyazı aydınlık
fotoğrafta okunmaz).

**Ton variant'ları, dilim 3** (#1003): `tint-ghost` — satır içi birincil eylem
(ekle, değiştir, aç): çerçevesiz, `text-primary-strong`, hover `bg-primary/10`.
`success-ghost` — satır içi tamamla / onayla: `text-success-strong`, hover
`bg-success/10`. Çağrı yerinde `variant="ghost"` + `text-primary` /
`text-success-strong` yazılmaz (kapı: öneksiz ya da kırılım / koyu önekli
`text-primary(-strong)` / `text-success(-strong)`; `hover:` ve `data-[state=on]:`
durum renkleri serbest). Menü satırı: yıkıcı `DropdownMenuItem`
`variant="destructive"` yazar, `text-destructive-strong` / `data-highlighted:`
elle yazılmaz. Yıkıcı hover kontrastı ölçüldü: `destructive` açık hover `/14`,
koyuda dinlenme ve hover `/10`; `destructive-outline` koyu hover `/10` (eski
`/20` ve `/30` bg-muted üstünde 3.4–4.0:1 idi). Ölçüm (kart / sayfa / bg-muted,
hover dahil): açık 5.06 / 4.57 / 4.65, koyu 5.65 / 6.22 / 4.60.

**Button `row`** satırları variant'tan bağımsız aynı çerçeve kutusundadır
(kenarlıksız variant'lar şeffaf 1px çerçeve alır): seçili `secondary` satır
`outline` komşularından kısa kalmaz, seçim değişince satır kaymaz. Hayalet
(`ghost`) satırın metni `foreground`'dur — soluk satır devre dışı gibi okunur.
Satır listesi kenardan kenara uzanıyorsa kabı `p-1` / `px-1` alır, yuvarlak
hover kabuk kenarına değmez.

**Seçili durum** `className` ile boyanmaz, `variant` değişir:
`variant={selected ? "secondary" : "outline"}` (seçim listesinde
`aria-pressed`). Tek/çok seçim `ToggleGroup` + `ToggleGroupItem`'dır:
- `variant="outline"` — seçili öğe birincil ton (`border-primary`,
  `bg-primary/10`, `text-primary-strong`; e-santral: mavi = eylem ve seçim).
  Etiket, fiyat grubu, modüller, ödeme yöntemi, çalışma günleri.
- `variant="segment"` — iOS segment denetimi: gri ray (`bg-muted`, 2px dolgu)
  içinde seçili öğe beyaz kart; öğe köşesi raydan bir kademe küçük. Birbirini
  dışlayan iki-üç görünüm/tip (`Bireysel / Kurumsal`, `Aylık / Yıllık`).
  `Tabs` `default` şeridiyle aynı dil, ama form değeri olduğu için `tablist`
  değil `radiogroup`.
- Öğe boyu `size="control"` (telefonda görünen seçici), seçenek kartı
  `size="row"`; `sm` (32px) yalnız masaüstüne özgü yoğun süzgeçtedir (lg+ tablo
  başlığı). Telefonda da görünen filtre çip satırı `control`'dür
  (`/communications`, #854). Grup erişilebilir ad taşır (`aria-label`).

**Seçici ölçüsü (#854).** Telefonda dokunulan her sekme şeridi ve seçici
(`TabsList`, `ToggleGroup`, tek başına `Toggle`) `size="control"` alır — seçenek
kartı `row`; `ToggleGroup`'un ölçüsü öğelere bağlamdan geçer, öğeye ayrıca
yazılmaz. `line` + `control` sayfa sekmesidir: stok (Parçalar / İşçilikler),
teknisyen adımları, kalem ekleme (Parça / İşçilik), araç geçmişi, Üyeler /
Ekipler, ekip detayı, katalog içe aktarma önizlemesi. Varsayılanlar (`line`
28px, Toggle 32px) **upstream'de kalır**, `control`'e çevrilmez:
- Taşımadan sonra uygulamada ölçüsüz kalan seçici ikidir ve ikisi de
  masaüstüdür: iş emri tablosu kolon başlığının sıralama menüsü (tablo yalnız
  lg+) ve tasarım vitrininin kayıt kalıbı (yoğun `line` örneği). İş emri
  detayının sayfa sekmeleri #911'de kalktı.
- Pazarlama kiti (`components/marketing/`) kendi `--mk-*` ölçeğini taşır ve
  kapı dışındadır. `components/sections/` altındaki dosyalar da varsayılan
  olarak kapı dışıdır (örnek: `BlogCategoryFilters` `line` sekmesi);
  `RuhsatDemoSection` (#929) artık `TabsList size="control"` kullanır ve
  `HeroLeadForm`, `ContactPage`, `demo-ocr-upload` ile birlikte kapı
  kapsamındadır (CTA'lar `Button size="lg"`). Segment sekmenin seçili
  tetikleyicisi primitive'de `bg-card`'dır (gri rayda beyaz kart).
- `ui/` primitive'leri registry'ye yakın kalır; yeni eklenen upstream bileşen
  ve örnek kod varsayılan ölçüyle gelir.
- Varsayılanın telefona sızmasını kapı engeller:
  `src/components/ui/control-sizing.test.ts` ölçüsüz `TabsList` /
  `ToggleGroup` / `Toggle`'ı yakalar; masaüstü istisnası `DENSE_SELECTORS`
  listesine gerekçesiyle girer, artık eşleşmeyen satır testi düşürür.
  CI'daki `quality` işi Playwright koşmaz (test, lint, typecheck, build); bu
  yüzden dokunma hedefinin CI bekçisi bu kaynak kapısıdır, 390px piksel
  ölçümü QA yürüyüşündedir.

**Mobil alt navigasyon** bu matrisin dışındadır: `MobileNavLink` bir `Button`
değil, `Link` (`src/components/layout/app-shell.tsx`).

**Pazarlama hapları** (`PillButton`, `kit.module.css`; #1531): telefon rahat,
masaüstü (≥768px) sıkı. Telefon: hero 48 · lg 48 · md 44 · nav 44; masaüstü:
hero 48 · lg 44 · md 40 · nav 44. Etiket 15–16px (≥14), köşe 12px. `lg` sayfa
içi birincil eylem ve pencere gönder düğmesidir; `md` bant/araç çubuğu düzeyi,
`nav` üst bant hapıdır (her genişlikte 44px). Ana sayfada üst bant hero/içerik
üstünde sabit durur (koyu buzlu hap + 44px düğmeler, aşağı kaydırınca gizlenir,
yukarı kaydırınca gelir; #1531). Çizilen küçük / dokunma 44px istisnası
`.round32::before`dir (diyalog kapatma düğmesi).

**Alt sayfanın telefon geri bağlantısı** (`‹ Müşteriler`,
`page-trail.module.css` → `.back`) görselde 18px satırdır: breadcrumb satırının
yerini alır ve başlığın Y konumunu liste sayfasıyla aynı tutar. Dokunma alanı
aynı yolla, şeffaf `::before` ile 44px'tir (#855). Satırı 44px'e büyütme.

## Yazı ölçeği

`text-xs` / `text-sm` / `text-base` duyarlıdır (`globals.css` → `--fs-*`):
telefonda 13 / 16 / 17px, masaüstünde 12 / 15 / 16px. Gövde `text-base`.

## Köşe yarıçapı

Uygulama içi köşeler GetirBakım yönetim paneliyle birebirdir (#1529, #1530, #1541).
Token'ların hepsi `globals.css`te:

| Token | Değer | Nerede |
| --- | --- | --- |
| `--radius` | 12px (`0.75rem`) | Popover, Select, DropdownMenu içeriği; `rounded-lg` buna bağlıdır |
| `--radius-xl` | 16.8px (`--radius * 1.4`) | Card, Dialog, AlertDialog, akordeon kartı (`rounded-xl`) |
| `--radius-panel` | 16.8px (`--radius * 1.4`) | Panel, KPI kartı (`var(--radius-panel)` / `rounded-(--radius-panel)`) |
| `--radius-dialog` | 16.8px (`--radius * 1.4`) | mobil BottomSheet üst köşesi |
| `--control-radius` | 12px, tek ölçek | Düğme, Input, Select tetikleyicisi, Textarea, InputGroup, Alert |

Kart, panel ve diyalog gölgesizdir; ayrımı 1px ince halka verir — Tailwind'de
`ring-1 ring-foreground/10`, CSS modüllerinde `box-shadow: var(--surface-ring)`.
Gölge yalnız açılır menüde (`shadow-md`, Popover/Select/DropdownMenu) kalır.

Düğme girdiyle aynı köşeyi taşır: `rounded-(--control-radius)` (12px, #1530);
`xs` / `compact` / `icon-xs` / `icon-compact` bir kademe küçük (`rounded-md`).
Hap yalnız rozet/çip (`Badge`) ve avatarlarda kalır. `--radius-sm/md` sabit değerlerdir (6 / 8px); `--radius-xl` 16.8px'tir (`--radius * 1.4`).

**Bilinçli istisna — InputGroup içindeki düğme.** `InputGroupButton`'ın `xs`
(varsayılan) ve `icon-xs` boyutları hap değildir: grubun köşesini eş merkezli
izler, `calc(var(--control-radius) - 3px)` = 9px, tek ölçek (kbd
rozeti `- 5px` = 7px). Kutunun içinde duran düğme kutudan yuvarlak olursa
köşesi çerçeveye çarpar; iç köşe her zaman dış köşeden küçüktür (#878).
`icon-sm` de aynı eş merkezli köşeyi alır (#1530); `sm` grup yüksekliğinde
durduğu için `Button`'ın kendi köşesini taşır.
Pazarlama yüzeyi bu token'lara bağlı değildir; `--mk-r-*` ölçeğini kullanır.

### İç içe köşe

Bir kutunun içindeki kutu dıştakinden daha az yuvarlak olmalı; aynı köşe iki
kutuyu "aynı yarıçap" gibi gösterir ve çerçeve köşeye çarpar (#898).

- Card (16.8) / panel (16.8) / Popover (12) / Dialog (16.8) içindeki kutu — bilgi
  kutusu, satır, bildirim, segment sarmalayıcı — `rounded-md` (8px).
- O kutunun içindeki kutu `rounded-sm` (6px).
- `rounded-lg`, `rounded-xl` ve `rounded-(--radius-panel)` yalnız **kaptır**:
  sayfa zemini üzerindeki bağımsız kutu, Popover/Select/Dropdown içeriği, diyalog
  kabuğu, yüzen öğe.
- Küçük resim ve ikon karoları aynı adımı izler (kartın içinde `rounded-md`).
  Avatar ve durum hapları `rounded-full` kalır.

Kapı: `src/lib/nested-radius.test.ts` (`harness:gates`). Card, panel, Popover
ve benzeri kapların (diyalog kabuğu dahil) içindeki `rounded-lg/xl` iç kutuyu
yakalar; `sm:` gibi önek ve `rounded-s-lg` gibi mantıksal kenarlar da sayılır,
`className` içindeki şablon metni, üçlü ifade ve `cn({...})` anahtarları taranır.
Sınırı: yalnız AYNI dosyadaki sözcüksel iç içeliği görür; başka dosyada Card
içine render edilen bileşenin kök köşesini ve değişkenden/prop'tan gelen
`className`i yakalamaz. Kapsam dilim dilim genişler; bilinçli
istisnalar dosyadaki `ALLOWLIST`te gerekçesiyle durur.

## Detay sayfası yüzeyi

Kayıt detay sayfaları (#1366) tek yüzeyi paylaşır:
`src/components/shared/detail-surface.tsx`. Başlık kartın dışında, 22px
(`DetailPanel` — `title`, `count`, `aside`); içerik ince halkalı (`--surface-ring`) beyaz kartta.
Etiket/değer satırı `DetailField` (48px satır, 15px yazı, etiket solda soluk,
değer sağda; uzun metin `stack`), liste satırı `DetailItem` (başlangıç / başlık
/ alt satır / zaman / son), başlığın yanındaki bağlantı `DetailPanelLink`
(`-strong` ton, telefonda 44px `::before`), boş durum `DetailEmpty`, serbest
blok `DetailBlock`, hap `DetailPill`. Sayfa kendi satır/kart yardımcısını
(`SectionCard`, `InfoRow`, `DefinitionRow`…), `Card` kabuğunu, 12px altı yazıyı ve
`uppercase tracking-wider` etiketi yazmaz; bölüm başlıklarında ve boş durumda
ikon yok. Kapı: `src/components/shared/detail-surface-coverage.test.ts`
(taşınmayı bekleyen sayfalar `PENDING`te, issue numarasıyla).

## Kurallar

- Toast kapatma düğmesi (#1289): görünür 20px; telefonda ve tablette (<1024px) 44px şeffaf
  `::before` ile dokunma alanı büyür (`globals.css`, ofsetler ekran kenarı için
  asimetrik). Düğmenin kendi ölçüsü değişmez.
- Toast + modal yerleşimi (#1318): sağdan açılan Sheet açıkken ≥1024px'te toast sol alta geçer;
  ince işaretçide ≥720px'te toast'ın yanında görünür `Alt T` ipucu çıkar (ekran okuyucu duyurusu
  modal oturumu başına bir kez); telefonda palet, üste taşınan toast şeridinin (100px) altından başlar (#1334): üstteki toast <1024px'te azami 84px'e kırpılır (başlık 2, açıklama 1 satır; kapatma düğmesi kırpılmasın diye `overflow: hidden` toast'ta değil `[data-content]`te); Alt+T ile odaklanınca ya da sonner `data-expanded` iken kırpma kalkar.
- Boyut sınıfları **çağrı yerinde ezilmez**. İhtiyacın olan ölçek yoksa varyant
  ekle, `className` yazma. `md` dışındaki kırılımla boyut değiştirme.
- Form kontrolleri (`Input`, `InputGroup`, `InputGroupInput`,
  `InputGroupTextarea`, `Textarea`, `SelectTrigger`, `AutocompleteInput`,
  `ComboboxInput`, `ComboboxChips`, `AutocompleteInputGroup`) ve onlara
  `className` ileten sarmalayıcılar (`FilterSelect`, `OrderItemUnitCombobox`,
  `CitySelect`, `DistrictSelect`) açılış etiketinde yükseklik (`h-*`, `min-h-*`, `size-*`),
  köşe (`rounded*`), yazı boyutu (`text-xs…xl`, keyfi uzunluk), satır
  yüksekliği (`leading-*`), dolgu (`p-*`, `py-*`, `pt-*`, `pb-*`), kenarlık
  kaldırma/kalınlığı (`border-0|none|transparent`, `border-2|4|8`), zemin
  (`bg-*`), gölge (`shadow-*`), halka (`ring-*`), `outline-*` ve yazı
  ağırlığı (`font-medium…`) taşımaz; `!` ve `md:` / `data-[…]:` önekleri de
  sayılır. CSS modülü sınıfı (`className={styles.x}`) da ihlaldir. Yeni bir
  sarmalayıcı `className`'i kontrole iletiyorsa kapının listesine eklenir
  (test bunu ister). `className` yerleşim içindir: genişlik, flex/grid, dış boşluk, ikon
  yeri için yatay dolgu (`pl-9`), `text-right`, `tabular-nums`, `font-mono`,
  `uppercase`, `tracking-*`. Textarea içerik yüksekliği yalnız ölçekten
  (`min-h-20`, `min-h-[80px]` değil). Bilinçli istisna gerekçesiyle
  `src/components/ui/control-call-sites.test.ts` listesine yazılır; artık
  eşleşmeyen istisna testi düşürür.
- Düğmeler ve seçiciler (#889): `Button`, `InputGroupButton`, onlara
  `className` / `*ClassName` ileten sarmalayıcılar (`PrintButton`,
  `PhotoDeleteButton`, `TechnicianAssign`,
  `SidebarTrigger`, `FilterSheet` `triggerClassName`…) ve `ToggleGroup` /
  `ToggleGroupItem` / `Toggle` açılış etiketinde yükseklik (`h-*` — `h-full` hariç,
  `min-h-*`, `max-h-*`, `size-*` — `size-full` hariç), köşe (`rounded*`), yazı
  boyutu, satır yüksekliği, dikey dolgu (`p-*`, `py-*`, `pt-*`, `pb-*`), yazı
  ağırlığı ve `focus*:` önekli `ring-*` / `outline-*` taşımaz. Öneksiz ya da
  yalnız ekran / kap genişliği veya tema önekli (`md:`, `max-md:`,
  `min-[…]:`, `@xl:`, `dark:`) `bg-background|card|transparent|muted` (yarı
  saydam `/95` dahil), `border-0|none|transparent` ve `shadow-none` de
  yasaktır: düğmeyi başka bir variant'a benzetir. CSS modülü sınıfı ihlaldir. Serbest olanlar: genişlik,
  flex/grid, hizalama, dış boşluk, yatay dolgu (`px-*`, `pl-*`), `text-left`,
  `whitespace-normal`, metin rengi, `hover:` / `disabled:` / `aria-*:` durum
  renkleri, durum tonu (`bg-destructive/10`), yüzen düğme gölgesi
  (`shadow-md`), `border-dashed`, `font-mono`, kart vurgu halkası
  (`hover:ring-2`), `before:` / `after:` dokunma alanı katmanı ve torun /
  kardeş seçicisi (`[&_svg]:`, `[&>svg]:`, `*:`) ile ikon boyutu. Öğenin
  kendisini seçen `[&]:` / `[&:not(:disabled)]:` sayılır. Satır içi bağlantı `size="inline"`, liste satırı / seçenek
  kartı / bırakma alanı `size="row"`, görsel karosu `size="tile"`. İstisna
  (tam ekran kamera deklanşörü, fotoğraf görüntüleyici şeridi, genel arama
  paleti satırı, kabuk arama alanı, pazarlama kiti alanı içindeki göster/gizle)
  gerekçesiyle `control-call-sites.test.ts` `EXCEPTIONS` listesindedir; `match`
  istisnayı dosyadaki tek etikete bağlar. `components/sections/` açılış
  sayfası bölümleri kapsam dışıdır; genel sayfaların ortak altbilgisi
  `sections/Footer.tsx` taranır. `TabsList` / `TabsTrigger` aynı kural setiyle
  taranır (#854): şerit yüksekliği (`h-auto`), dolgusu (`p-0`, `pb-0`), zemini
  ve tetikleyici ölçüsü/köşesi/dolgusu varyanttan gelir; sekmeler arası yatay
  boşluk şeridin yerleşimidir (`gap-*`, şerit `px-*`). Çağrı yeri şeride
  genişlik, grid/flex, `justify-start`, `border-b` çizgisi ve taşma kaydırması
  verir. Kör nokta:
  sabite çıkarılmış sınıf (`TILE`), `className`'i nesneden yayan
  `{...props}`, `buttonVariants({ className })` çağrısı ve başka modülden
  yeniden dışa aktarılan CSS modülü nesnesi (`order-detail-surface`'ten gelen
  `detail` — tarayıcı yalnız dosyadaki `*.module.css` içe aktarımını tanır)
  taranmaz — sabite boyut sınıfı yazılmaz, `className` JSX'te `cn(...)` ile
  verilir.
  Ton da variant'tan gelir (#925, #928): öneksiz (ya da kırılım / tema önekli)
  `border-destructive/*` → `variant="destructive-outline"`, `bg|border-primary/N`
  → `variant="tint"`; HER önekte `text-destructive(-strong)` / `bg-destructive(/N)`
  → `"destructive-ghost"` / `"destructive-outline"`, `bg|border-warning(/N)` →
  `"warning-tint"`, `bg|border-white|black/*` → `"on-photo"` / `"on-photo-ghost"`
  / `"on-photo-scrim"`; `hover:bg-primary/10` gibi birincil durum tonları
  serbest kalır. Gerekçeli istisnalar `control-call-sites.test.ts`
  `EXCEPTIONS`'ta (taklit modu bandı, fotoğraf sil dairesi, satır içi iptal
  bağlantısı, yakıt çubuğu).
- `ToggleGroupItem` / `TabsTrigger` / `TabsList` üzerinde `!` ile yükseklik
  ezilmez (`h-7!`). Telefonda tek başına duran eylem düğmesi `default` ya da
  üstüdür; `sm/xs/compact` yoğun satır ve araç çubuğu içindir.
- `compact` yalnız yoğun yönetim tabloları ve araç çubukları içindir.
- Dekoratif kareler (avatar, ikon rozeti, görsel küçük resmi, tam ekran
  fotoğraf görüntüleyicinin kendi kontrolleri) kontrol değildir; bu matrisin
  kapsamı dışındadır.
- Ham HTML etkileşimli kontrol kullanılmaz. Form gönderimi için kullanıcıya
  görünmeyen `input[type="hidden"]` alanları ve bir `Button`'un tetiklediği
  gizli dosya seçici (`type="file"` + `className="hidden"`) istisnadır.
- Akordeon (#926): `Accordion`, `AccordionItem`, `AccordionTrigger` ve
  `AccordionContent` açılış etiketinde yükseklik (`h-*` — `h-full` hariç,
  `min-h-*`, `max-h-*`, `size-*`), köşe (`rounded*`), yazı boyutu ve ağırlığı,
  satır yüksekliği (düzyazı `AccordionContent`'te serbest), dolgu (`p-*`,
  `px-*`, `py-*`…), öneksiz nötr zemin (`bg-card|background|muted|transparent`),
  kenarlık kaldırma (`border-0|none|transparent`), gölge, halka kalınlığı /
  boşluğu (`ring`, `ring-1`, `ring-inset`, `ring-offset-*`), `outline-*`, alt
  çizgi (`underline`, `no-underline`) ve iç parça ezmesi
  (`**:data-[slot=accordion-trigger-icon]:…`, `[&_[data-slot=accordion-…]]:…`)
  taşımaz. Torun seçicisi düğmedeki gibi atlanmaz: `[&_button]:py-5`,
  `[&_a]:no-underline`, `[&_p]:mb-0` de ihlaldir. Kart, dolgu ve tetikleyici
  yüksekliği yerine kökte `variant="card"` / `"disclosure"` seçilir. Serbest:
  genişlik, flex/grid, `gap-*`, `items-*`, `space-y-*`, dış boşluk, metin rengi
  (`hover:text-foreground` dahil), ayraç çizgisi (`border-t`), kenarlık ve
  halka rengi — `card` kenarlıksız olduğu için durum tonu halka rengiyle
  (`ring-warning/30`, `ring-success/30`) —, durum zemini (`bg-primary/[0.04]`),
  `scroll-mt-*`. Kapı: `control-call-sites.test.ts` → `ACCORDION_FORBIDDEN`.
- Açılır bölüm (#950): `Collapsible`, `CollapsibleTrigger` ve
  `CollapsibleContent` açılış etiketinde animasyon (`animate-*`), taşma
  (`overflow-*`), yükseklik (`h-*` — `h-full` hariç —, `min-h-*`, `max-h-*`) ve
  çıplak `hidden` taşımaz; açma/kapama animasyonu ve gizleme primitive'dedir
  (`keepMounted` kapalıyken DOM'da tutar). Dolgu, kenarlık ve zemin
  `CollapsibleContent`'e DEĞİL iç kapsayıcıya verilir — aksi hâlde yükseklik
  animasyonu dolgu+kenarlık kadar bir değerde takılır, 0'a kapanmaz; odak halkası
  da böylece kırpılmaz. `CollapsibleTrigger` her zaman `asChild` ile
  mevcut `Button`'ı sarar ve `className` taşımaz. Kapı:
  `control-call-sites.test.ts` → `COLLAPSIBLE_FORBIDDEN`.

Matrisi `src/components/ui/control-sizing.test.ts`,
`src/components/ui/control-call-sites.test.ts` ve
`src/app/design/design-system.test.ts` CI'da bekçiliyor.
