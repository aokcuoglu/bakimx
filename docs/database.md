# Veritabanı yönetimi

Şema değişikliği, migration ve yedekleme için tek referans. Kaynak-doğruluk
`prisma/schema.prisma` + `prisma/migrations/`.

Ortamlar ve altyapı için [releasing.md](./releasing.md) ve
[deployment/](./deployment/) klasörüne bak.

---

## 1. Zihinsel model

- **Migration'lar deploy'da OTOMATİK uygulanır.** Hem `deploy-dev-aws.yml` hem
  `deploy-prod-aws.yml`, servisi güncellemeden **önce** tek seferlik bir ECS
  görevinde `prisma migrate deploy` çalıştırır. Bu bir **kapıdır**: migration
  patlarsa deploy durur ve çalışan uygulamaya dokunulmaz. Elle migration
  çalıştırmanıza gerek yok.
- **`migrate deploy` ileri-yöneliktir.** Yalnız `prisma/migrations/` içindeki
  uygulanmamış migration'ları çalıştırır. Migration açıkça `DROP`/`DELETE`
  içermedikçe veri silmez.
- **Baseline `0_init`.** Tüm şemayı sıfırdan kuran tek, replay-edilebilir
  migration (v0.5.8'de geçmiş squash'landı). Sonrasındaki her değişiklik ayrı
  bir artımlı migration.
- **dev ve prod ayrı RDS örnekleridir.** dev asla prod verisine dokunmaz.

---

## 2. Şema değişikliği iş akışı

```bash
# 1) prisma/schema.prisma'yı düzenle
# 2) migration üret + yerel DB'ye uygula:
bun run db:migrate          # = prisma migrate dev
# 3) üretilen prisma/migrations/<ts>_<isim>/ klasörünü COMMIT et
```

Sonrası: `main`'e merge → prod deploy'unda migration kapısı çalışır (otomatik).

> ⚠️ **app-dev otomatik değil.** `dev`'e merge tek başına deploy tetiklemez
> (2026-08-17, BAK-90), dolayısıyla **migration da uygulanmaz**. Migration içeren
> bir merge'in squash mesajına `[deploy-dev]` yaz; unutulursa app-dev'in şeması
> koddan geride kalır ve orada test eden herkes anlamsız Prisma hatalarıyla
> karşılaşır. Sonradan fark edilirse: Actions → *Deploy to AWS dev* → Run workflow.
> Ayrıntı: [releasing.md](./releasing.md).

> **Yerel geliştirme AWS dev DB'sine bağlanır** (`.env.local` → `localhost:5433`,
> `bun run db:tunnel` ile SSM tüneli açıkken). `db:migrate` yerel authoring,
> `db:deploy` tünelden AWS dev'e uygular.

### Paralel worktree uyarısı

Birden fazla worktree tek DB'yi paylaşıp `migrate dev` çalıştırırsa Prisma
yabancı migration'ları **drift** sayar ve reset önerir. Paralel şema işi
yapıyorsanız o worktree'ye ayrı bir veritabanı verin.

### Şemada görünmeyen ham dizinler

Prisma kısmi (`WHERE …`) ve ifade (`(regexp_replace(…))`) dizinlerini şemada
ifade edemez; bunlar migration'da ham SQL ile kurulur ve `schema.prisma`'da
ilgili modelin üstünde `/// DİKKAT — şemada görünmeyen HAM dizin` notu taşır.

| Dizin | Ne yapar | Migration |
|---|---|---|
| `LaborSession_one_open_per_order` | İş emri başına en fazla bir açık işçilik sayacı (#1062) | `20261128100000_labor_session_one_open_per_order` |
| `Customer_workshopId_taxNumberDigits_key` | Atölye başına rakamlara indirgenmiş vergi no tekil, tüm müşteri tipleri; yalnız anlamlı numaralar (≥ 10 hane, tümü aynı rakam değil) (#1251) | `20261201115644_customer_tax_number_unique` |

Kural: `migrate dev`'in ürettiği bir migration bu dizinlerden birini `DROP INDEX`
ediyorsa **kabul edilmez** — o satırı sil ya da migration'ı yeniden üret. CI'daki
drift kontrolü (`prisma migrate diff --from-config-datasource --exit-code`) ve
`migrate dev --create-only` bugün (Prisma 7.8) bu dizinleri fark olarak görmez —
#1251'de izole DB'de ikisi de boş çıktı verdi. Prisma sürümü yükseldiğinde bu
değişebilir; o yüzden üretilen migration'ı yine oku.

#### Vergi no dizini: sürüm öncesi kontrol ve kurtarma

Vergi no dizini mükerrer veri varken kurulamaz: migration önce yalnız grup
sayısını raporlayıp durur (değerleri loga basmaz).

**Sürüm öncesi (salt-okunur) kontrol** — dizinle aynı koşul, tüm müşteri
tipleri; deploy'dan önce hedef ortamda `0` dönmeli (01-12-2026: dev ve prod `0`):

```sql
SELECT count(*) FROM (
  SELECT 1 FROM "Customer"
  WHERE length(regexp_replace("taxNumber", '[^0-9]', '', 'g')) >= 10
    AND regexp_replace("taxNumber", '[^0-9]', '', 'g') !~ '^([0-9])\1+$'
  GROUP BY "workshopId", regexp_replace("taxNumber", '[^0-9]', '', 'g')
  HAVING count(*) > 1
) g;
```

**Mükerrer varken deploy edilirse:** `migrate deploy` **P3018** ile düşer ve
migration `_prisma_migrations`'a başarısız olarak yazılır. Mükerrerleri silmek
yetmez — sonraki her `migrate deploy` **P3009** ile düşer. Bu çözülene kadar o
ortamda bundan **sonraki hiçbir migration uygulanmaz** (deploy'un migrate kapısı
kırmızı kalır). Kurtarma sırası:

1. Yukarıdaki salt-okunur sayımı o ortamda koş; kaç grup olduğunu gör.
2. Mükerrerleri Müşteriler › Olası Mükerrerler (`/customers/duplicates`, #1237)
   ile birleştir; sayım `0` dönene kadar tekrarla.
3. Başarısız kaydı geri alındı olarak işaretle — o ortamın veritabanına karşı:
   `bunx prisma migrate resolve --rolled-back 20261201115644_customer_tax_number_unique`.
   AWS'de (RDS yalnız VPC içinden erişilir) bunu deploy'un migrate adımı gibi
   tek seferlik bir ECS görevi olarak koş: `deploy-dev-aws.yml` /
   `deploy-prod-aws.yml`'deki `aws ecs run-task` çağrısı, komut ezmesi
   `cd /migrate && node node_modules/prisma/build/index.js migrate resolve --rolled-back 20261201115644_customer_tax_number_unique`.
4. Yeniden deploy et; `migrate deploy` migration'ı baştan uygular.

Geri alma: yeni bir migration ile
`DROP INDEX "Customer_workshopId_taxNumberDigits_key";` — uygulama kontrolü
dizin olmadan da çalışır.

### Tetikleyiciyle dolan kolon: `Customer.nameKey` (#1250)

Müşteri adı aramasının boşluk / Türkçe harf duyarsız anahtarı (`"ABC OTO"` →
`abcoto`, `"IŞIK"` → `isik`). Kolonu uygulama değil `Customer_set_name_key`
tetikleyicisi doldurur (migration `20261201115343_customer_name_key`): her
INSERT/UPDATE'te fullName, companyName, firstName+lastName ve contactName
katlanıp boşlukla birleştirilir, uygulamanın gönderdiği değer ezilir. Katlama
tablosu `src/lib/customers/name-search.ts` ile birebir aynıdır; birini
değiştiren diğerini de değiştirir (`name-search.test.ts` karşılaştırır).

- `db push` tetikleyiciyi kurmaz: öyle kurulmuş bir veritabanında kolon boş
  kalır ve katlanmış arama ("abcoto") hiçbir şey bulmaz — ham `contains` yine
  çalışır. QA/yerel veritabanını `migrate deploy` ile kurun.
- Katlama tablosu değişirse yeni bir migration fonksiyonu `CREATE OR REPLACE`
  eder ve `UPDATE "Customer" SET "nameKey" = ''` ile anahtarları yeniden
  hesaplatır.
- Bu kolonda indeks yok (trigram/`pg_trgm` bilinçli olarak eklenmedi); arama
  atölye indeksiyle daraltılıp tek kolonda `LIKE '%anahtar%'` yapar.

---

## 3. Veri-kaybı footgun'ları

| Tehlike | Neden | Doğrusu |
|---|---|---|
| `bun run db:push` (prod/dev'e) | Migration geçmişini atlar; kolon/tablo silinmişse veri kaybettirir | Yalnız tek seferlik yerel prototip. Kalıcı değişiklik = migration. |
| `bun run db:migrate` (`migrate dev`) uzak DB'ye | Drift görürse **tam reset** (drop+recreate) tetikleyebilir | `migrate dev` yalnız YEREL. Uzakta yalnız `migrate deploy`. |
| `prisma/seed.ts` prod'a | Bilinen şifreli demo tenant + tahmin edilebilir public token enjekte eder | `NODE_ENV=production`'da bloklanır (override: `ALLOW_PROD_SEED=true`). |
| Rename/remove içeren migration | `migrate deploy` onu çalıştırır → veri düşer | Yıkıcı migration'ları elle review et; boş app-dev'de geçen bir migration prod verisinde patlayabilir. |
| Uygulanmış bir migration'ı düzenlemek | Checksum tutmaz, geçmiş bozulur | Asla düzenleme; yeni migration ekle. |

---

## 4. Yedekleme & geri yükleme

Prosedürün tamamı, RTO/RPO hedefleri ve tatbikat kaydı:
[operations/disaster-recovery.md](./operations/disaster-recovery.md). Buradaki
liste yalnız özet.

- **Otomatik:** RDS otomatik yedekleme + point-in-time recovery. Prod'da saklama
  **7 gün**, pencere 02:00–03:00 UTC; dev'de 3 gün. CDK'da (`bakimx-prod-*`
  stack'leri) tanımlı.
- **Geri yükleme:** RDS snapshot'ından ya da PITR ile **yeni** bir örneğe restore
  edilir (canlı yerinde onarılmaz); doğrulandıktan sonra `bakimx/prod/db-url`
  sırrı yeni endpoint'e çevrilip ECS servisi yenilenir.
- **Foto/görsel (S3):** DB yedeği yalnız obje anahtarlarını tutar, dosyalar
  object storage'da. `bakimx-media-prod` versiyonlaması **açık** (eski sürüm 365
  gün yaşar), yani silinen fotoğraf geri alınabilir.
- **Restore tatbikatı:** `bash scripts/dr-drill.sh` — geçici bir instance'a geri
  yükler, `scripts/dr-verify.ts` ile doğrular, siler. İlk tatbikat 2026-08-19'da
  yapıldı: 6 dk 58 sn, başarılı. Çeyreklik tekrarını
  `.github/workflows/dr-drill-reminder.yml` hatırlatır.

---

## 5. Hızlı referans

| İhtiyaç | Komut |
|---|---|
| Yerel şema değişikliği | `bun run db:migrate` |
| AWS dev'e migration uygula (tünelden) | `bun run db:deploy` |
| Migration durumu | `bunx prisma migrate status` |
| Şemayı doğrula | `bun run db:validate` |
| Prisma Studio | `bun run db:studio` |
| SSM tüneli aç | `bun run db:tunnel` (prod: `db:tunnel:prod`) |
| Araç kataloğunu seed'le | `bun run db:seed-catalog` |
| Yerel DB'yi sıfırla (yıkıcı) | `./scripts/local-reset.sh` |

---

## 6. Sorun giderme

**`relation "..." already exists`** — Hedef DB'de tablolar var ama
`_prisma_migrations` geçmişi yok. `0_init`'i çalıştırmadan uygulanmış işaretle:

```bash
bunx prisma migrate resolve --applied 0_init
```

Ardından `migrate status` ile doğrula. (Temiz AWS cutover'ından sonra bu durumun
çıkmaması gerekir; çıkarsa yanlış DB'ye bakıyor olabilirsiniz.)

**`migrate status` yeşil ama `migrate dev` reset istiyor** — Paylaşılan/drift'li
bir DB'de yabancı migration var. Elle SQL + `migrate deploy`/`migrate resolve`
ile ilerleyin; `migrate dev` kullanmayın.

**Prisma `ECONNREFUSED localhost:5432`** — Yerel Postgres ayakta değil:
`docker compose -f docker-compose.local.yml up -d`. AWS dev DB'sine bağlanıyorsanız
tünelin (`bun run db:tunnel`, port **5433**) açık olduğundan emin olun.

**Beklenmeyen 500'ler / `Connection terminated unexpectedly` / `ECONNREFUSED
localhost:5433`** — Neredeyse her zaman tünel kopmasıdır, uygulama hatası değil.
SSM oturumu boşta kalınca (AWS varsayılanı 20 dk), dev deploy'u ECS task'ını
değiştirince veya laptop uyuyunca düşer. `bun run db:tunnel` artık **kendi kendini
onarır**: 5 dakikada bir keepalive paketi göndererek boşta-kapanmayı önler, oturum
yine de düşerse ECS task'ını yeniden çözüp saniyeler içinde bağlanır. Yani tüneli
elle yeniden başlatmanız gerekmez; kod hatası aramadan önce yalnızca terminaldeki
tünel çıktısına bakın (`lsof -nP -iTCP:5433 -sTCP:LISTEN` boşsa tünel gerçekten
kapalıdır). Tünel tekrar tekrar "Could not resolve target" diyorsa AWS SSO oturumu
bitmiştir: `aws sso login --profile bakimx-dev`.
