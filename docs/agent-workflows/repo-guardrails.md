# Repo tuzakları — birikimden çıkan kurallar

Bu dosya, BakımX'te **birden çok kez tekrarlanan** hataların kuralları. Her madde
bir PR/commit veya kaynaktaki bir testle gerekçelendirilmiştir; kaynağı olmayan
kural buraya yazılmaz. Teslimat akışının tamamı için
[issue-delivery.md](./issue-delivery.md), komutlar ve tech stack için
[`AGENTS.md`](../../AGENTS.md).

## 1. Kalite kapısı: dört komut, tek sıra

CI (`quality` işi) tam olarak şunları koşar — lokalde de aynısını koş
([`.github/workflows/quality.yml`](../../.github/workflows/quality.yml)):

```sh
bun test
bun run lint
bun run typecheck
bun run build      # SESSION_SECRET gerektirir
```

**`quality` her PR'da koşar** (`dev` ve `main`). 22-11'den beri tek
entegrasyon noktası `origin/dev`: PR yalnız yeşil `quality` ile merge edilir,
ardından birincil checkout `origin/dev`'e fast-forward edilir (#789). Repo public
olduğu için GitHub-hosted dakikalar ücretsiz; eski `ci` label kapısı ve akşam
batch'i emekliye ayrıldı. Ajan altyapısı: [docs/harness/README.md](../harness/README.md).

`bun run lint` **uyarıyla değil, hatayla** düşer; mevcut uyarı sayısını
artırmamak yeterli değil, sıfır hata gerekir. Lint hatası yüzünden bloke olmuş
PR'lar iki kez ayrı temizlik PR'ı gerektirdi (PR #347, PR #351).

**Bilinen bastırma:** react-hook-form `form.watch()` React Compiler tarafından
memoize edilemiyor ve `react-hooks/incompatible-library` hatası veriyor. Bu
kullanım güvenli; dosya başına `eslint-disable` yorumu ile bastırılır (PR #347 —
`working-hours-form.tsx`, `communication-settings-form.tsx`,
`vehicle-create-form.tsx`, `supplier-form.tsx`). Yeni bir form eklerken aynı
deseni kullan, kuralı `eslint.config` seviyesinde kapatma.

## 2. Dallar kısmen korumalı — neyin kapalı, neyin açık olduğunu bil

2026-08-17'de GitHub Pro alındı (Actions dakikası bitince, BAK-86) ve branch
protection **açıldı** (BAK-89). Öncesinde API `403` dönüyordu; bu dosyanın eski
sürümündeki "hiçbir dal korumalı değil" ifadesi artık geçersiz.

| | `main` | `dev` |
|---|---|---|
| Silme | ❌ engelli (**admin dahil**) | ❌ engelli (**admin dahil**) |
| Force push | ❌ engelli (**admin dahil**) | ❌ engelli (**admin dahil**) |
| PR zorunlu | ✅ 0 onay | — açık |
| `quality` check zorunlu | ✅ | — |
| Dalın güncel olması (`strict`) | ✅ açık | — |
| Admin bypass (`enforce_admins`) | ❌ kapalı | ❌ kapalı |

Tablodaki iki satır **varsayılmadı, ölçüldü** (2026-08-17, BAK-89). Tek kullanımlık
bir `tmp-*` dalına aynı kural seti uygulanıp depo sahibinin token'ıyla denendi:

```
DELETE /git/refs/heads/tmp-*   → 422 "Cannot delete this branch"
PATCH  ... force=true          → 422 "Cannot force-push to this branch"
```

Aynı test `enforce_admins: false` iken de tekrarlandı ve **yine 422** döndü — yani
silme/force-push yasağı admin muafiyetinden bağımsız olarak herkese uygulanıyor.
`enforce_admins` bu ikisini değil, **PR ve `quality` zorunluluğunu** admin için de
bağlayıcı yapar.

Kararların gerekçesi:

- **`main`'de admin bypass kapalı** — §2.3'teki olay (30-07'de `main`'e PR'sız iki
  commit, ikisi de sessizce prod'a çıktı) artık *alarm* değil **duvar**. Hotfix yolu
  kapanmıyor: [`releasing.md`](../releasing.md) §Hotfix zaten "main'den dallan,
  main'e PR aç, merge et" diyor — yani belgeli akış hiçbir zaman doğrudan push
  değildi. Gerçekten çaresiz kalınırsa admin korumayı 10 saniyede kapatabilir ve bu
  iz bırakır; sessiz bir push iz bırakmıyordu.
- **`main`'de `strict` açık** — `main`'e yalnız release PR'ı geliyor, yani "açık tüm
  PR'lar yeniden `quality` koşar" maliyeti burada pratikte sıfır (kıyas: `dev`'e ayda
  onlarca PR). Karşılığında release PR'ı `main`'i tam olarak içermeden merge
  edilemiyor — `main`'e girmiş bir düzeltmeyi sessizce geri alan bir sürüm mümkün değil.
- **`dev`'de PR/check zorunlu değil** — `sync-main-to-dev.yml` `dev`'e **doğrudan**
  push ediyor (release sonrası `main`'i geri merge'ler). Hem PR zorunluluğu hem
  zorunlu status check bu push'u reddeder ve her release sonrası sync'i kırar.
  Kapatılabilir (`bypass_pull_request_allowances` ile `github-actions` uygulamasına
  muafiyet), ama kazancı düşük: ajanlar zaten PR ile giriyor ve PR'sız bir commit'in
  **ship edilmesi** `pr-origin` kapısıyla engelli (§2.4). Bilinçli açık kutu.

Ortadan kalkan risk: **dal silme, force push ve `main`'e PR'sız push**. Geriye kalan
risk: `dev`'e PR'sız push (ship edilemez) ve `dev`'e açılan PR'larda **bayat dal** —
onun panzehiri hâlâ §2.1'deki disiplin.

### 2.1 Yeşil tik merge sonucunu kanıtlamaz

Yeşil tik yalnız PR head'inin yeşil olduğunu söyler, `dev` ile birleşmiş halinin
değil. Deploy workflow'ları bu yüzden kapıyı ship edecekleri commit'e karşı
yeniden koşar. Bunun bedeli iki kez ödendi:

- **PR #338**, PR #334'ün eklediği `WorkshopEntryQR` çağrısını bayat bir dal
  üzerinden squash merge ederek düşürdü; bileşen dosyaları repoda kaldı ama hiç
  render edilmedi. PR #341 (BAK-54) geri getirdi.
- **PR #339** uygulama kodunda `BakimxOrder` modellerini kullanıyordu ama Prisma
  şeması ve migration'ı PR'da yoktu; `dev` üzerinde build kırıldı ve teslimat
  PR #343 ile komple revert edildi.

Kural: push'tan önce `git fetch origin dev && git merge origin/dev`, sonra
kapıları **birleşmiş hal üzerinde** tekrar koştur. Merge öncesi
`git diff origin/dev --stat` çıktısını oku — dokunmadığın bir dosya siliniyorsa
dalın bayattır.

### 2.2 `.githooks/pre-push` caydırıcıdır, engelleyici değildir

`.githooks/pre-push` `dev` ve `main`'e doğrudan push'u reddeder ve `postinstall`
`core.hooksPath=.githooks` yazar — ama bu bir koruma değil, kas hafızası
düzeltmesidir. Üç yoldan atlanır: `git push --no-verify`, `ALLOW_DIRECT_PUSH=1`,
ve `bun install` hiç çalışmamış bir checkout (hook kayıtlı değildir). Ayrıca
GitHub web arayüzünden yapılan düzenleme/merge hook'u hiç görmez. "Hook var" bir
dalın korunduğu anlamına **gelmez**.

### 2.3 PR'sız `main` push'u artık engelli — alarm ikinci katman

> **17-08 güncellemesi (BAK-89):** `main` artık PR zorunlu ve admin muafiyeti
> kapalı, yani aşağıda anlatılan push sınıfı **gerçekleşmeden** reddediliyor.
> `main-push-guard.yml` silinmedi (maliyeti ~1 dk/push): geriye kalan tek yol —
> korumayı elle kapatıp push edip geri açmak — hâlâ alarm verir. Yani bu guard'ın
> kırmızıya dönmesi bugün "birisi korumayı kapattı" demektir.

30-07'de `main`'e PR'sız iki commit girdi (`3079291`, `3f038e7`); ikisi de prod
deploy'u tetikledi ve **kimse haberdar olmadı**.
[`main-push-guard.yml`](../../.github/workflows/main-push-guard.yml) bu sessizliği
kapatır: `main`'e her push'ta commit'in bir PR'dan gelip gelmediğini sorar
(`commits/<sha>/pulls`), gelmemişse run'ı **kırmızıya düşürür** ve tek seferlik
bir issue açar.

Ne yaptığı konusunda dürüst ol: bu **engelleme değil, bildirimdir**. Commit dala
çoktan girmiştir ve prod deploy'u çoktan başlamıştır; alarm olaydan *sonra* haber
verir. `paths-ignore` bilinçli olarak yoktur — 30-07'deki push'lar `.yml`
dosyalarıydı, bir doküman filtresi tam da yakalaması gereken sınıfı kaçırırdı.
Ayrıca `push` olayında workflow'un **pushlanan commit'teki** sürümü çalışır, yani
guard'ı aynı doğrudan push'ta silen biri yakalanmaz.

### 2.4 PR'sız commit dev veya prod'a çıkamaz

Alarm haber verir, kapı durdurur:
[`deploy-dev-aws.yml`](../../.github/workflows/deploy-dev-aws.yml) ve
[`deploy-prod-aws.yml`](../../.github/workflows/deploy-prod-aws.yml) içindeki
`pr-origin` job'ları, kendi `deploy` job'larının `needs`'inde. `dev` veya `main`'e
gelen commit bir merged PR'a bağlı değilse ilgili deploy **başlamadan düşer**
(alpkaan onayı, 2026-08-15; BAK-59 ve BAK-62).

Bu da dalları korumaz — commit `dev` veya `main`'de kalır, yalnız ship edilmez.
Ve bilinçli bir kaçış yolu var: PR kontrolünün `if`'i job seviyesinde değil **adım**
seviyesindedir, yani `workflow_dispatch` ile elle çalıştırıldığında job sıfır adımla
yeşil geçer. Gerçek bir hotfix'te prod'a çıkmanın hiçbir yolunun kalmaması kapının
kendisinden büyük risk; elle çalıştırma zaten iz bırakır (kim başlattı Actions'ta
görünür) ve `main-push-guard` yine kırmızıdır. **Bu adım-seviyesi `if`'i job
seviyesine taşıma**: o zaman dispatch sırasında job *skipped* olur ve ona bağlı
`deploy` da atlanır.

Karıştırma: `deploy-dev-aws.yml`'de bu adım-seviyesi `if`'in yanında bir de
**job-seviyesi** `if` var (`[deploy-dev]` işaretçisi, §6). İkisi farklı işler
yapıyor ve birleştirilemez — ayrıntı workflow'un kendi yorumunda.

### 2.5 Release merge'ünde `dev`'i SİLME — silinirse otomatik geri gelir

15-08'de release PR'ı ([#364](https://github.com/aokcuoglu/bakimx/pull/364),
`dev -> main`) merge edilirken head dalı **elle** silindi. Repo ayarı suçlu
değil: `delete_branch_on_merge` zaten `false`; silme merge ekranındaki "Delete
branch" düğmesine basılmasıydı. `dev` bir issue dalı değil, **kalıcı entegrasyon
dalıdır** — release'den sonra da yaşamaya devam eder.

Bedeli tek bir dal kaydından ibaret değildi, zincirleme oldu:

- ajanlar dallanacak tabanı kaybetti (`issue/*` dalları `origin/dev`'den açılır),
- `deploy-dev-aws.yml` (`push: dev`) bir daha tetiklenemez hale geldi, yani
  `app-dev.bakimx.com` deploy alamaz oldu,
- `sync-main-to-dev.yml` aynı dakikada düştü (18:44, `a95f453`):
  `actions/checkout` `ref: dev` bulamadı.

İçerik kaybı olmadı — release `dev`'i `main`'e merge ettiği için `main`'in ağacı
`dev`'in son commit'iyle (`42467e3`) byte-byte aynıydı; dal `main`'den geri
yaratıldı.

**Aynı hata 17-08'de tekrarlandı** (PR [#384](https://github.com/aokcuoglu/bakimx/pull/384),
v0.14.0 release merge'ü) — ve bu kez onarım da çalışmadı: `dev-branch-guard.yml`
de bir Actions job'ı, arızalı olan da Actions'ın kendisiydi (ücretsiz dakika
kotası dolmuştu, BAK-86). **Onarım mekanizması onardığı şeyle aynı tek arıza
noktasına bağlıydı.** `dev` elle, `main`'den geri yaratıldı (ağaç hash'i birebir
aynıydı, içerik kaybı yine yok).

İki olaydan sonra kalıcı çözüm kondu: **17-08 itibarıyla silme sunucu tarafında
engelli** (§2 — `allow_deletions: false`, admin dahil). Yani bu artık *olamaz*.
[`dev-branch-guard.yml`](../../.github/workflows/dev-branch-guard.yml) yine
duruyor (`delete` olayında `dev`'i `main`'den yeniden yaratır ve bir issue açar)
ama artık **ikinci savunma hattı**, birinci değil — koruma elle kapatılırsa diye.

Dürüst ol: guard bir **engelleme değil, onarımdır** ve iki koşulda işe yaramaz —
Actions bloke olduğunda ve silme ile geri gelme arasındaki pencerede açılmış bir
PR hedefini kaybettiğinde. Kural hâlâ geçerli: release merge'ünde o düğmeye basma.

## 3. Şema ve onu kullanan kod aynı PR'da gider

Yeni bir Prisma modeli/alanı kullanan kod, `prisma/schema.prisma` değişikliği ve
`prisma/migrations/` altındaki migration ile **aynı PR'da** olmalı (PR #343 kök
neden bölümü). `bun run db:push` bir teslimat aracı değildir, yalnız lokal
prototipleme içindir ([`AGENTS.md`](../../AGENTS.md):15).

Aynı revert'in ikinci bulgusu: dinamik rota klasörü literal `\[id\]` adıyla
eklenmişti. Dinamik segment klasörleri kabuk kaçışı olmadan `[id]` yazılır.

## 4. Birim testi `*.test.ts`, e2e testi `*.e2e.ts`

Playwright'ın varsayılan `*.spec.ts` deseni `bun test`in topladığı desenle
kesişiyor ve `bun test`i "Playwright Test did not expect test() to be called
here" ile düşürüyor — `dev` ve ona açılan tüm PR'lar kırmızı olmuştu (PR #306).
Ayrım artık [`playwright.config.ts`](../../playwright.config.ts):7-10 içinde
sabit: e2e testleri `*.e2e.ts` ile bitmek zorunda.

## 5. Kaynak tarayan regresyon kapıları

Bu testler davranışı değil **kaynak kodun kendisini** tarar. Bir kuralı ihlal
eden yeni kod, ilgili ekranı hiç açmadan `bun test` ile kırmızıya düşer. Yeni
kod yazmadan önce hangisinin kapsamına girdiğine bak:

| Test | Neyi engeller |
|---|---|
| `src/lib/ui-contract.test.ts` | Yönetim yüzeylerinde (`admin`, `analytics`, `reports`, `settings`) ham `<button>/<input>/<select>/<textarea>` ve sabit `text-red-500` tipi renkler |
| `src/lib/theme-tokens.test.ts` | `@theme` içinde tanımı olmayan renk token'ı (Tailwind sessizce hiç kural üretmez — PR #241) ve WCAG AA altındaki kontrast |
| `src/lib/ui-contract.test.ts` (BAK-189) | `shadcn/tailwind.css`teki `@custom-variant data-open/data-checked/…` köprüsünün kaybolması — kaybolursa kısayolu kullanan her sınıf tek seferde ve sessizce ölür; ayrıca `data-open:`in Tooltip'te tutmaması |
| `src/lib/ui-contract.test.ts` (BAK-190) | Base UI Escape guard'larının paylaşılan bileşenlerden düşmesi ya da call-site'lara geri kopyalanması — düşerse Combobox seçimi / Autocomplete serbest metni Escape'te sessizce siliniyor, diyalog içindeki popup'ta tek Escape ikisini birden kapatıyor |
| `src/components/ui/control-sizing.test.ts` | Upstream shadcn `nova` kontrol ölçeğinin (tek ölçek, breakpoint yok) ve `--radius`'un bozulması — bkz. [ui-control-sizing.md](../ui-control-sizing.md) |
| `src/components/ui/control-call-sites.test.ts` | Form kontrollerinin (`Input`, `InputGroup`, `Textarea`, `SelectTrigger`, `AutocompleteInput`, `ComboboxInput`…) çağrı yerinde ölçü/görünüm ezmesi (`h-7`, `rounded-*`, `text-sm`, `bg-*`, `shadow-*`…) ve görünür ham dosya seçici — yoğun yer `size="sm"`/`"compact"` seçer (#888) |
| `src/components/ui/input-appearance.test.ts` (#952) | `Input` / `InputGroup` `appearance` varyantlarının (`ghost`, `inline`, `quiet`, `soft`) sınıf sözleşmesinin bozulması — hayalet alan görünümü çağrı yerinde değil varyanttan gelir (`harness:gates`'te, #998) |
| `src/components/ui/control-ancestor-override.test.ts` (#998) | `components/ui/` dışında form kontrolünü ata seçicisiyle ezmek (`[&_input]`, `[&_textarea]`, `[&_select]`, `[&>input]`, `[&_[data-slot=input…]]`, `[&_[data-slot=select-trigger]]`, `**:data-[slot=input]`) — `control-call-sites` yalnız kontrolün kendi `className`'ini görür, `<div className="[&_input]:border-0">` ondan geçerdi. Görünüm `appearance` varyantıyla verilir. Kontrol olmayan torunlar (`[&_svg]`, `[&_[data-slot=icon-box]]`) serbest |
| `src/components/ui/tabs-overflow.test.ts` | Kaydırılabilir sekme şeridinde düz `justify-center` (taşan şeritte ilk sekme erişilemez oluyor — #277) |
| `src/components/ui/collapsible.test.ts` (#950) | `src/` altında (`components/ui/` hariç) elle `aria-expanded` yazan aç/kapa düğmesi ve ham `<details>`/`<summary>` — aç/kapa bölüm `<Collapsible>` + `<CollapsibleTrigger asChild>`; kapalıyken DOM'da kalması gereken alanlar `keepMounted`. Kör nokta: `aria-expanded`'sız aç/kapa görünmez |
| `src/lib/nested-radius.test.ts` (#898) | Kart/panel/popover (12-14px) içinde aynı dosyada kapla aynı köşeyi (`rounded-lg/xl`) taşıyan iç kutu — iç köşe `rounded-md`, onun içindeki `rounded-sm` olmalı ([ui-control-sizing.md](../ui-control-sizing.md) → İç içe köşe). Yalnız aynı dosyadaki sözcüksel iç içeliği görür; kapsam şimdilik siparişler/panel/müşteriler/araçlar |
| `src/lib/rbac-coverage.test.ts` | Yetki kapısını hiç çağırmayan yeni mutasyon action'ı (#183); `"use server"` modülünde çıplak `requireAuth` ve şube-güvenli kapısı (`requireBranchAuth` / `getCurrentUserWithWorkshop` / `requireFeatureWorkshop` / `requireWritable*`) olmayan export — bayat kapalı-şube oturumu ev atölyesine düşüp başka şubenin verisini okurdu (#1228); istisna `BRANCH_AUTH_ALLOWLIST`'e gerekçesiyle. Kör nokta: bir export bloğu sonraki üst düzey `export`a kadar sürer, sonraki bir yardımcıdaki/yorumdaki kapı çağrısı da sayılır; yalnız `src/app` altındaki `"use server"` dosyaları (admin hariç) taranır |
| `src/lib/api-route-gate-coverage.test.ts` (#1222) | `route.ts` içinde POST/PUT/PATCH/DELETE handler'ı (ve Prisma yazma çağrısı — `.create(`/`.update(`/`.upsert(`/`.delete(`/`…Many(`/`$executeRaw` — yapan — dosyanın TAMAMINDA aranır — ya da yazan `actions` fonksiyonuna devreden `GET`, #1242; Prisma olmayan `.delete(`/`.update(` de eşleşir, fail-closed) `requireWritableWorkshop(permission)` / `requireWritableFeatureWorkshop` / `bakimxCatalogWriteGuard` çağırmıyor (ya da bu kapıyı çağıran bir `actions` fonksiyonuna devretmiyor), kapı `try` dışında kalıyor ya da `assertWritableOr403` geri geldi — `getCurrentUserWithWorkshop()` ile yazan route geçici-şifre ve rol kapısını atlar. Devreden handler'ın çağırdığı HER `actions` fonksiyonu kapılı olmalı; `export { x as POST }`, `export const { … }`, `export *` yasak. Kör nokta: handler bloğu sonraki üst düzey `export`a kadar sürer, sonraki bir yardımcıdaki/yorumdaki kapı çağrısı da sayılır; yazmayı `@/lib` yardımcısına saklayan GET görünmez; `export { GET }`, `export let/var GET` ve `export { … } from` biçimleri yasak. İstisna `ALLOWLIST` / `PREFIX_ALLOWLIST`e gerekçesiyle (`harness:gates`'te) |
| `src/lib/api-route-gate-coverage.test.ts` (#1282) | `route.ts` içinde `@/lib/auth`'tan çıplak `requireAuth` / `requireIdentity` / `getCurrentUser` / `isAuthenticated` ya da `@/lib/session`'dan `getSession` içe aktarımı — bayat kapalı-şube oturumunda ev atölyesi verisi döner; şubeye özel okuma `requireBranchAuth()` (try içinde). İstisna `BARE_AUTH_ALLOWLIST`e gerekçesiyle. Kör nokta: çıplak `requireAuth`'u saran `@/lib` kapısı görünmez |
| `src/lib/action-gate-result-coverage.test.ts` (#1280) | `src/app/**/*actions.ts` içinde (admin/ hariç) çıplak `await requireWritableWorkshop(` / `await requireWritableFeatureWorkshop(` — kapı hatası fırlarsa istemcide toast yerine genel hata ekranı açılır; kapı `resolveGate(() => …)` ile çağrılır ve `{ error, code, gate }` (`{ ok }` şekilli action'da `gateOkFalse`) döner (#1225). Ayrıca `resolveGate` kullanan bir action'ı içe aktaran `src/app/api/**/route.ts` `gateActionResultResponse` içermeli (yoksa kapı sonucu 400/200 olur). Kör nokta: değişkene atanıp sonra beklenen ya da `.then` ile zincirlenen kapı, başka adla içe aktarılan kapı, `src/lib` yardımcıları, `*actions.ts` adlı olmayan `"use server"` dosyaları; route iddiası dosya düzeyindedir; istemcinin sonucu gösterdiğini denetlemez. İstisna `ALLOWLIST`e gerekçesiyle (`harness:gates`'te) |
| `src/middleware-api-prefixes.test.ts` (#1240) | `src/app/api/*` altında yeni bir üst dizin `middleware.ts`'teki `PROTECTED_API_PREFIX`e eklenmemiş ve testteki `EXCLUDED` haritasında gerekçesiyle de yok — listede olmayan iş yeri API'si oturumsuz isteği middleware'de 401'lemez, satış oturumunu 403'lemez (`/api/vin`, `/api/plate` böyle açıktaydı). Liste `middleware.ts` kaynağından ayrıştırılır (dosya yalnız `middleware`/`config` dışa vermeli). Bilinçli public/imzalı dizin `EXCLUDED`a ≥20 karakter gerekçeyle (`harness:gates`'te) |
| `src/lib/technician-api-access.test.ts` (#1497) | `src/app/api/*` altında yeni bir üst dizin `TECHNICIAN_ALLOWED_API_PREFIXES`e (`technician-route-access.ts`) ya da testteki gerekçeli OFFICE_ONLY haritasına yazılmamış — `/api` teknisyen kapısı (`enforceTechnicianApiGate`, `requireIdentity` içinde, veritabanı rolüyle) deny-by-default: usta/cirak/staff yalnız izinli ön eklere erişir, bayat yönetici çerezi işe yaramaz. Kör nokta: yalnız üst dizini görür, izinli dizinin altındaki ofis ucu o dizinin kendi yetki kapısına kalır; `requireAuth`/`requireIdentity` çağırmayan (ör. `getSession` kullanan) route kapıya hiç uğramaz; yol başlığı yoksa (cron/betik) karar verilmez (`harness:gates`'te) |
| `src/lib/member-rank-coverage.test.ts` (#1498, #1510, #1517) | Üye/ekip action'ında rütbe kapısı eksikliği (çıplak `ROLE_RANK[…]`) ve aktör rolünün Workshop kilidi ÖNCESİ okunması: `team/actions.ts` ve `teams/actions.ts`te konsol-yolu `guardMemberRoleChangeTx`/`guardMemberActiveChangeTx`/`guardMemberEditTx`, `actorRole: user.role` biçiminde oturum rolü, `$transaction` içinde `user.role` / `assertCan(GrantTeam\|EditTeam\|GrantRole)(user,` / `canActOnMember(user.role`; her listedeki action `readActorTx(tx` (kilitten SONRA) ya da `…AsActorTx(tx` çağırmalı, `teams/actions.ts`in her export'u listede olmalı (yeni action atlayamaz), `team/actions.ts`te `MEMBER_TARGETING`deki her action kilitli yol (`…AsActorTx(tx`, `readActorTx(tx`, e-posta kapsamı) taşımalı ya da listede olmalı, işlem içinde çıplak `assertCanManageTeam(user)` yasak, kapılar çağıran rolü argüman almaz, `admin/actions.ts` aktör okumaz. Kilit altında rol + ekip izinleri (`team.manage` dahil) okunur; oturumdaki değerler yalnız kilit öncesi hızlı yoldur. Kör nokta: kaynak taraması — rol başka adlı değişkene kopyalanıp geçirilirse görünmez, işlem sonrası kod da taranır (yanlış pozitif olabilir); `inviteId` alan her export (`resendInviteAction`, `revokeInviteAction`) da listede olmalı; kör nokta: parametresi `inviteId` adını taşımayan (`id`, `FormData`) davet hedefli export bu kurala takılmaz (`harness:gates`'te) |
| `src/lib/intake/photo-visibility.test.ts` | Fotoğraf okuyan sorguda `VISIBLE_PHOTO` filtresinin unutulması — soft-delete edilmiş kare galeride/PDF'te geri görünür |
| `src/lib/test-mock-isolation.test.ts` | Kendi test dosyası olan bir modülün `mock.module` ile sahtelenmesi — sahte süreç geneli kalıcıdır ve asıl testi dosya sırasına göre düşürür (§7). "Kendi testi" = `<modül>.test.ts` ya da modülü doğrudan (takma ad/göreli, statik/`await import`) içe aktarıp sahtelemeyen her test (#1280); `src/lib/testing/*.ts` ortak sahteleri de taranır. İstisna modül ya da `dosya::modül` anahtarıyla gerekçesiyle. Aynı belirteci `installTransparentMock` ile şeffaf kurup başka dosyada ham `mock.module` ile sahtelemek de yasak — yakalanan "gerçek" ham sahte olurdu (#1296); bu kural yalnız test dosyalarını tarar, `src/lib/testing` yardımcıları (ör. `gate-action-mocks.ts`'in ham `@/lib/auth` sahtesi, gerçek dışa aktarımları kopyalayıp kendi penceresi dışında devrettiği için zararsız) kapsam dışı |
| `src/lib/format-date-coverage.test.ts` | `timeZone` vermeyen tarih/saat biçimlemesi (`toLocaleDateString`/`toLocaleTimeString`/`Intl.DateTimeFormat`, tarih seçenekli `toLocaleString`) ve sunucu dosyasında `date-fns` — prod konteyneri UTC'de koşarsa 09:00 randevu 06:00 görünür (#861). Biçimleme `@/lib/format-date` ile |
| `src/lib/branches/branch-closed-fetch-coverage.test.ts` (#1292, #1294) | `src/{components,hooks,lib,app}` altında (test/e2e, `src/app/api/**`, her `route.ts` ve yardımcının kendisi hariç) çıplak `fetch(` (araya boşluk/satır sonu girse de) — bayat kapalı-şube oturumunda iş yeri rotalarının 403 `branch_closed`'ı genel hata/boş durum gibi görünür; `branchFetch` (`@/lib/branches/branch-closed-fetch`) tek tam sayfa kurtarmaya gider. URL'ye bakılmaz, dosya düzeyinde taranır (uç noktayı parametreyle alan `scan-client.ts` de yakalanır); çıplak `window/globalThis/self.fetch(` de sayılır. İstisna: `PREFIX_EXCLUDED` (`app/admin/`, `components/auth/`, `components/marketing/`, `components/sections/`, `components/site-assistant/` — oturumsuz ya da şubeye bağlı olmayan yüzeyler) ve `ALLOWLIST` (oturumsuz/kimlik-kapılı istemci çağrıları ve sunucu tarafı dış sağlayıcı istemcileri); ikisi de ≥20 karakter gerekçeli, bayat anahtar düşer. `branchFetch` sunucuda (`window` yok) düz `fetch`e geçer, süreç geneli kurtarma kilidine dokunmaz; tarayıcıda bekletilen çağrı `BRANCH_CLOSED_REARM_MS` (10 sn) sonra `BRANCH_CLOSED_SESSION_MESSAGE` ile reddedilir. Sunucu rotaları yine de `branchFetch(` içeremez. `/api/branches/switch` (`branch-switch-request.ts`) kurtarma yoludur, bilerek düz `fetch`. Kör nokta: `const f = fetch` / `fetchImpl: typeof fetch = fetch` takma adı, `XMLHttpRequest`/`sendBeacon`, taranan köklerin dışındaki modüle saklanan fetch; yorumdaki `fetch(` yanlış pozitif verir (`harness:gates`'te) |
| `src/lib/branches/branch-closed-catch-coverage.test.ts` (#1303, #1346) | `branchFetch(` içeren `try`'ın `catch`'inde sabit dize/şablon metni basıp ne `branchFetchErrorMessage(err, "yedek")`/`isBranchClosedSessionError(err)` ne de `userErrorMessage(err, "yedek")` (`@/lib/user-error`, #1354) — kurtarma kilidi yeniden kurulunca reddedilen çağrının `BRANCH_CLOSED_SESSION_MESSAGE`'ı yutulur, kullanıcı "Bir hata oluştu" görür. Sabit içermeyen (sessiz) catch serbest. İstisna `ALLOWLIST`e gerekçesiyle (`harness:gates`'te). Zincir kuralı (#1322): kökü doğrudan `branchFetch(…)` olan `.then(…).catch(cb)`'nin `cb` gövdesi aynı kurala tabidir(`res.json().catch` gibi başka köklü zincirler kapsam dışı); `.then<T>(`, `?.catch(`, `)!.catch(` ve `.then(a, onRejected)` (ikinci argüman satır içi işlevse) dahil (#1346). Aynı dosyada `const AD = "metin"` ile bildirilen dize sabiti catch/zincir gövdesinde kullanılırsa sabit metin sayılır. Const kuralı kapsam/kullanımı çözümlemez: dosyadaki herhangi bir `const X = "…"` adı, gövdede nesne anahtarı dışında geçtiği her yerde sabit metin sayılır (ör. `if (mode === MODE) setFailed(true)` yanlış pozitif verir); istisna `ALLOWLIST`e gider (#1346). Kör nokta: yalnız bayrak yazan catch/zincir (`setFailed(true)`), `branchFetch`i saran yardımcılar ve `Promise.all` köklü zincirler, değişkene atanıp sonra `.catch`lenen söz, zincirde dize/regex içi parantez, sarmalayıcıdan başlayan zincir (`wrap(branchFetch(…)).catch`), `.then(a, handler)` ile ayrı bildirilmiş işleyici; sabit metin başka dosyadan içe aktarılan/`let`/nesne alanı (`MESSAGES.x`)/türetilmişse görünmez (yalnız aynı dosyadaki `const` dize görünür; `"a" + "b"`, çok bildirimli `const A = 1, MSG = "…"`, `satisfies` ve içinde `//` geçen dize sabit olarak tanınmaz; `) !.catch(` boşluklu biçim görünmez); `<bağlama>.message` okumak muaf DEĞİLDİR (#1354); yalnız `console.error(err)` de yetmez; allowlist dosya başına ihlal sayısını sabitler; mesajın ekrana basıldığını kanıtlamaz; dize/regex içindeki süslü parantez eşleşmeyi şaşırtabilir |
| `src/lib/user-error-coverage.test.ts` (#1354) | `src/components` ve `src/hooks` altında `<id> instanceof Error ? <id>.message` / `… && <id>.message` — ağ hatasında "Failed to fetch", bozuk yanıtta JSON parse metni toast'a düşer. Bilinçli sunucu mesajı `UserFacingError` (`ScanError`, `SupplierResponseError` onun alt sınıfı) fırlatarak opt-in olur, catch `userErrorMessage(err, "Türkçe yedek")` ile okur (kapalı-şube mesajını da korur). İstisna `ALLOWLIST`e gerekçesiyle. Kör nokta: `String(err)` ve `` `${err}` ``, `instanceof` koruması olmayan `.message` okuması (`(err as Error).message`), koşul ile okumanın ayrı ifade olduğu `if (e instanceof Error) toast.error(e.message)`, `src/lib`/`src/app`, ayrı değişkene atanan mesaj; yorumdaki örnek yanlış pozitif verir (`harness:gates`'te) |
| `src/lib/istanbul-bounds-coverage.test.ts` | Süreç saat diliminde gece yarısı kuran çok argümanlı `new Date(y, m, d)`, `.setHours(` ve `.toDateString(` — prod konteyneri UTC'de koşarsa "bugün" TR 03:00'te başlar, TR 00:00–03:00 kayıtları önceki güne/aya düşer (#874, #904). Gün/ay sınırları `@/lib/istanbul-time` ile (`istanbulDayBounds`, `istanbulDayStart`, `istanbulMonthStart`). Tüm `src/`'i tarar, `"use client"` dosyaları dahil; istisna yalnız gerekçesiyle `INTENTIONAL`a, geçiş bekleyen dosya issue numarasıyla `PENDING_MIGRATION`a |
| `src/lib/app-route-segments.test.ts` (#1158) | Ana sitede (bakimx.com) bilinmeyen yol 404, bilinen uygulama segmenti app host'a 301 — `src/app/(app)` ya da kökteki yeni uygulama dizini `APP_ROUTE_SEGMENTS`'e yazılmazsa eski bağlantısı 404 verir; `(site)` altındaki sayfa `src/lib/public-pages.ts`'te yoksa prod ana sitede 404 verir (`harness:gates`'te) |
| `src/lib/order-total-recalc-coverage.test.ts` (#831) | `serviceOrderItem`'e yazan ya da `ServiceOrder` indirim/KDV'sini değiştiren, ama `recalcOrderPayment` çağırmayan dosya — saklanan `ServiceOrder.grandTotal` (liste "Toplam" sıralaması) bayatlar. Toplamı etkilemeyen yazım gerekçesiyle `ALLOWLIST`e |
| `src/lib/hover-surface.test.ts` (#1542) | `src/**/*.tsx` dize literalinde (a) dinlenme zemini `bg-background` / çıplak `bg-muted` + `hover:bg-muted(/N)` — `--muted` sayfa zeminiyle aynı ton, hover görünmez; (b) `sticky` + yarı saydam `group-hover:bg-<token>/N` — kaydırılan satır hücrenin içinden görünür, opak `color-mix` kullanılır; (c) aynı varyant zincirinde iki `hover:bg-*` — biri ölü. İstisna `ALLOWLIST`e ≥20 karakter gerekçeyle; bulgusu kalmayan istisna düşer. Kör nokta: yalnız `.tsx` taranır (`.ts`teki cva varyantı / sınıf sabiti görünmez); yalnız TEK literal içine bakar (`cn("…", "…")` parçaları, şablonun `${}` ile bölünmüş parçaları, değişkendeki `className` görünmez); zemini ata öğeden gelen satır, bileşen varyantıyla gelen hover (`Button variant="outline"` + `className="hover:bg-…"`), `md:`/`dark:` önekli (a) eşleşmesi taranmaz (`harness:gates`'te) |
| `src/components/shared/detail-surface-coverage.test.ts` (#1366) | Taşınmış detay sayfasında (müşteri, tahsilat, araç detayı, servis pasaportu; `DETAIL_FILES`) dosya-yerel satır/kart yardımcısı (`function SectionCard` / `InfoRow` / `DefinitionRow` / `DetailRow` …), `text-[10px]`/`text-[11px]`, `uppercase tracking-wider`, aynı dizede `text-primary` + `hover:text-primary` bağlantı ya da `@/components/ui/card` — bölüm `DetailPanel`, satır `DetailField`/`DetailItem`, bağlantı `DetailPanelLink` (`@/components/shared/detail-surface`). Taşınmayı bekleyen sayfa `PENDING`te issue numarasıyla; ihlali kalmayan sayfa listede durursa test düşer (liste yalnız küçülür). Kör nokta: başka adla yazılmış yerel yardımcı, başka dosyaya taşınmış satır bileşeni, değişkene saklanan `className` (`harness:gates`'te) |

`rbac-coverage`, `photo-visibility`, `test-mock-isolation`, `format-date-coverage`, `istanbul-bounds-coverage` ve `control-call-sites`
bilinçli istisnalar için gerekçeli bir allowlist tutar. İstisna gerekiyorsa oraya **gerekçesiyle** ekle; testi gevşetme
ya da taramayı daraltma.

## 6. `dev`'e merge app-dev'e deploy ETMEZ — `[deploy-dev]` yaz

17-08'den beri [`deploy-dev-aws.yml`](../../.github/workflows/deploy-dev-aws.yml)
**opt-in**: `dev`'e giden push yalnızca head commit mesajında `[deploy-dev]`
geçerse deploy eder, yoksa tüm job'lar `skipped` olur ve **0 dakika** faturalanır
(alpkaan onayı, 2026-08-17; BAK-90). Elle çalıştırma her zaman deploy eder:
Actions → *Deploy to AWS dev* → Run workflow.

Neden: bu tek workflow 17 günde 125 run ve faturanın **%73'ü**ydü (her run 16
faturalanabilir dakika, 11'i arm64 build). Ücretsiz kota bunun için doldu ve
v0.14.0'ın prod deploy'unu saatlerce bloke etti (BAK-86). app-dev'e günde 7 kez
ihtiyaç yok — QA izole worktree'de lokal/tünelli DB ile yapılıyor, app-dev'in
asıl işi sürüm öncesi paylaşımlı doğrulama.

Squash mesajına işaretçiyi ne zaman ekleyeceksin:

| Durum | İşaretçi |
|---|---|
| PR yeni bir **migration** içeriyor | **ZORUNLU** — dev DB'sine `migrate deploy` yalnız bu deploy içinde koşar; unutulursa app-dev şeması koddan geri kalır |
| Değişikliği paylaşımlı ortamda birinin görmesi gerekiyor | ekle |
| Sürüm öncesi doğrulama turu | ekle (ya da elle dispatch) |
| Sıradan feature/fix PR'ı, QA worktree'de yapıldı | **ekleme** |

app-dev'in bayat kalması normaldir ve bir arıza değildir; sürüm öncesi zaten elle
deploy ediliyor ([releasing.md](../releasing.md) §Sürüm çıkarma adım 2).

**Concurrency grubu da işaretçiye bağlı (#1075).** Yalnız deploy edecek run'lar
(`[deploy-dev]` veya elle çalıştırma) `aws-dev-deploy` grubunu paylaşır; işaretsiz
push kendi tek kullanımlık grubuna girer. Neden: GitHub bir grupta yalnız **bir
bekleyen** run tutar ve yeni kuyruğa giren, öncekini `cancelled` yapar
(`cancel-in-progress: false` bunu engellemez). Tek grup varken bir deploy sürerken
kuyruğa giren işaretli run, ardından gelen sıradan bir merge tarafından sessizce
düşürülüyordu — 28-11'de #1067'nin migration'ı app-dev'e bu yüzden gitmedi ve elle
dispatch ile kurtarıldı. Grubun koşulu job-seviyesi `if` ile birebir aynı kalmalı;
`src/lib/deploy-dev-concurrency.test.ts` ikisini karşılaştırır.

## 7. `mock.module` süreç geneli ve KALICI — geri alınamaz

`bun test` tüm dosyaları tek süreçte koşar. `mock.module("X", …)` bir dosyada
çağrıldığında X'in kayıt defterindeki girdisi **kalıcı olarak** değişir; dosya
bittiğinde geri alınmaz ve `mock.restore()` bunu kapsamaz. Sonuç: X'i asıl test
eden dosya, sahteleyen dosyadan SONRA çalışırsa gerçek modül yerine sahteyi alır.

Bu bir sıra kumarıdır: dosya keşif sırası platforma göre değişir. 19-08'de
[PR #427](https://github.com/aokcuoglu/bakimx/pull/427) lokalde 1580/1580 yeşilken
CI'da `src/lib/push/send.test.ts`'in **dördü de** düştü — `push-dispatch.test.ts`
`@/lib/push/send`'i sahteliyordu ve CI'da ondan önce koşuyordu. Dört testin de
aldığı `{sent: 1, failed: 0, removed: 0}` sahtenin sabit dönüş değeriydi.

Kural: **kendi test dosyası olan bir modülü sahteleme.** Sahtelemek istediğin şey
test ettiğin şeyse, kodu ayır — BAK-129'da alıcı çözümlemesi
(`resolveTechnicianPushDelivery`) gönderimden ayrıldı ve test artık
`@/lib/push/send`'i hiç yüklemiyor. `src/lib/test-mock-isolation.test.ts` bunu
tarar; gerçekten gerekiyorsa allowlist'e gerekçesiyle ekle.

"Kendi test dosyası" yalnız `<modül>.test.ts` değildir: modülü doğrudan — takma
adla ya da göreli yolla, statik ya da `await import` ile — içe aktaran ve onu
kendisi sahtelemeyen **her** test dosyası o modülün gerçeğini test eder (#1280).
`@/lib/auth`un `auth.test.ts`i yok ama `auth-password-gate`, `auth-session-errors`,
`auth-stale-closed-session` ve `impersonation-revoke` testleri onu gerçek haliyle
yükler; kapı testlerinin ilk sahtesi bu dosyaların 12 testini, sahte
`@/lib/cashbox/recalc` de `recalc-stored-total`ın 3 testini dosya sırasına göre
düşürüyordu. Tarama artık içe aktarmaları da görür; #1280'den önce var olan
ihlaller allowlist'te "önceden var" gerekçesiyle durur.

Ortak bir modülü sahtelemek şartsa sahteyi **şeffaf** yap:
`src/lib/testing/gate-action-mocks.ts` gerçek dışa aktarımları kurulumdan önce
kopyalar ve sahte davranışı yalnız kendi test dosyası koşarken (`beforeEach` →
`afterAll`) gösterir; diğer her an çağrıyı gerçek modüle devreder.

Şeffaf sahte kalıbı (#1288): gerçek testi olan bir modülü sahtelemek zorundaysan
`mock.module` yerine `src/lib/testing/transparent-mock.ts` içindeki
`installTransparentMock(mock, specifier, fake, { beforeEach, afterAll })` kullan — gerçek
dışa aktarımlar önce kopyalanır, sahte yalnız o dosyanın testleri koşarken etkindir,
diğer her an gerçek modüle devreder. Kapı-sonucu testleri için eşdeğeri
`gate-action-mocks.ts`. Bir modülün bağımlılığını (ör. `@/lib/session`) sahtelerken de aynısı
geçerli: gerçek `@/lib/auth` erken yüklendiyse sahte bağımlılık ona sızar.
Sınır: yardımcı "gerçeği" belirtecin ilk kurulduğu anda yakalar; daha önce koşan bir
dosya aynı belirteci ham `mock.module` ile sahtelediyse yakalanan o sahtedir. #1296'dan
beri ham `@/lib/session` sahtesi kalmadı (üç auth testi şeffafa geçti), aynı belirteci
şeffaf kurup ham sahtelemek `test-mock-isolation.test.ts` ile test dosyalarında yasak
(`src/lib/testing` yardımcıları taranmaz) ve gerçek modülde
işlev karşılığı olmayan sahte anahtar sessizce sabit yazılmak yerine fırlatır. Ayrıntı
yardımcının başlığında.

Lokalde tek dosya çalıştırmak bu sınıfı **yakalamaz** — `bun test`i tam koş. Sıra
şüphesi varsa sahteleyen dosyayı öne alarak dene, ama sırayı **varsayma, ölç**:
`bun test` (1.3) dosyaları ne argüman ne de alfabe sırasıyla koşar. Sahteleyen
dosyanın `src/0000-probe.test.ts` adlı geçici bir kopyası pratikte önce koşar;
gerçek sırayı `bun test --reporter=junit --reporter-outfile=<dosya> …` çıktısındaki
`<testsuite name=…>` sırasından doğrula, kopyayı sonra sil.
