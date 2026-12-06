# Changelog

BakımX sürüm geçmişi. Her sürümün ayrıntılı notu [`docs/releases/`](./docs/releases/) altındadır. Sürümler [SemVer](https://semver.org/lang/tr/) ve dev→staging→main akışını izler (bkz. [docs/releasing.md](./docs/releasing.md)).

## Yayınlanmamış (Unreleased)
Henüz yok — v0.25.0 hazırlandı.

## 0.25.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.25.0 | Üye e-postası ekleme/doğrulama/değiştirme, şube kapatmadan önce CSV, kapalı şubeyi yeniden açma, yetki ve ekip kapılarının sıkılaşması, hızlı model araması | [v0.25.0](./docs/releases/v0.25.0.md) |

0.25.0 öne çıkanlar: kullanıcı adıyla açılmış üyeye **e-posta eklenebiliyor**, adres **doğrulama bağlantısıyla** onaylanıyor, değiştirilip kaldırılabiliyor; kullanıcı kendi e-postasını profilinden ekleyebiliyor (#1442, #1447–#1450, #1458, #1459). Şube kapatmadan önce **CSV dışa aktarma** (#1201), kapalı şubeyi **yeniden açma** süzgeç, sahibe e-posta ve CLI ile (#1216, #1466, #1511). `/api` teknisyen kapısı veritabanı rolüyle ve **varsayılan-ret** (#1497); eşit rütbeye işlem yapılamıyor, üye/ekip/davet işlemleri aktörü **kilit altında** yeniden okuyor (#1498, #1507, #1510, #1517, #1520); kasa ve gelir raporları `cashbox.manage` istiyor (#1485, #1488, #1492). Model araması saklanan anahtarda (#1343). Oturumu düşmüş sekme hata ekranı yerine girişe geçiyor (#1516, #1521). **4 geriye uyumlu migration.** Elle eklenecek env yok. Prod sonrası `membership-role-drift` kuru koşusu (#1443).

## 0.24.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.24.0 | Ek özellik iptalini geri almada ücret onayı, şube kapatırken açık sipariş uyarısı, eski Premium için dönem sonu bilgisi, Türkçe/aksan duyarsız model araması, ortak detay yüzeyi, Türkçe hata mesajları | [v0.24.0](./docs/releases/v0.24.0.md) |

0.24.0 öne çıkanlar: "İptali geri al" artık **ücret etkisini söyleyen bir onay** açıyor (#1219). Şube kapatma penceresi **açık siparişleri sayıp uyarıyor**, kapatmayı engellemiyor (#1200). Dönemi süren eski Premium hesapta "Paketi yönet" **dönem sonu bilgi penceresi** açıyor (#1406). Atölyedeki **model araması Türkçe harf ve aksan duyarsız** (#1342). Müşteri, araç, tahsilat, pasaport, teklif, randevu, hatırlatma, parça, tedarikçi ve iş emri detayları **ortak başlık ve detay yüzeyine** geçti (#1365, #1366, #1394–#1397, #1405). Kullanıcıya yabancı hata metni yerine **Türkçe yedek mesaj** gösteriliyor (#1354, #1380, #1392). Kapalı şube oturumu `/checkout`, `/onboarding` ve satın alma sihirbazında da kurtarılıyor (#1231, #1345). Kilitli planda havale kartı IBAN talimatını gösteriyor (#1326). **Migration yok.** Elle eklenecek env yok.

## 0.23.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.23.0 | Mükerrer müşteri birleştirme ve önleme, vergi no tekil dizini, kapalı şubede yazma kilidi ve yeniden açma, GetirBakım atölye kimliği, API kapıları | [v0.23.0](./docs/releases/v0.23.0.md) |

0.23.0 öne çıkanlar: mükerrer müşteriler **birleştirilebiliyor** ve "Olası Mükerrerler" görünümünde gruplanıyor (#1237); kayıt anında telefon/vergi no eşleşmesi mükerreri önlüyor (#1238, #1249), vergi no atölye başına **DB'de tekil** (#1251). Müşteri araması boşluk ve Türkçe harf duyarsız, liste sayfalı (#1250). **Kapalı şubede yazma kilidi** (#1192), admin kapalı şubeyi **yeniden açabiliyor** (#1191), kapanan şubedeki oturum açık şubeye yönleniyor (#1210). GetirBakım çağrıları atölye kimliğini `X-Partner-Customer-Id` ile gönderiyor (#1205, #1214). Yazan API route'ları şifre + rol kapısında (#1222, #1240). **2 geriye uyumlu migration.** Elle eklenecek env yok. Sürüm öncesi prod vergi no mükerrer sayımı = 0 olmalı.

## 0.22.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.22.0 | Self-servis şube kapatma, ek şube hakkını dönem sonunda iptal, sihirbazda "İptali geri al", admin bekleyen iptaller | [v0.22.0](./docs/releases/v0.22.0.md) |

0.22.0 öne çıkanlar: hesap sahibi bir şubeyi **kendisi kapatabiliyor**. Veri silinmiyor, kapalı şube şube hakkından düşüyor ve girişte görünmüyor (#1176). **Ek şube hakkı dönem sonunda self-servis iptal** edilebiliyor (#1122). Bekleyen iptal varken şube sihirbazı satın alma önermiyor, nedeni açıklıyor ve **yerinde "İptali geri al"** sunuyor (#1175, #1180, #1179). Admin hesabın **bekleyen dönem sonu iptallerini** görüp kaldırabiliyor (#1174); ek özellik MRR'ı iptaller sonrası değeri gösteriyor (#1177, #1181). Telefonda Select listesi kaydırırken titremiyor (#1172), 3B modelde dokunulan panel mavi (#1182). **1 geriye uyumlu migration** (`Workshop.closedAt`). Elle eklenecek env yok.

## 0.21.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.21.0 | Parça ekle tek form, GetirBakım kaynak sorusu, iş emri Eksikler bölümü, ilk satın almada ek şube hakkı, telefonda galeriden fotoğraf, Araç Görselleri | [v0.21.0](./docs/releases/v0.21.0.md) |

0.21.0 öne çıkanlar: **Parça ekle tek forma indi**, Stoktan / Dışarıdan alındı seçimi ve Marka → Stok kodu aramasıyla (#1148). GetirBakım ürününde **"Parça nereden gelecek?"** sorusu var, stok ve GetirBakım'daki aynı parça tek satırda (#1149); GetirBakım'a ulaşılamazsa arama bunu söylüyor (#1155). İş emri detayına **Eksikler** bölümü (#1146) ve yapışkan işlem şeridi geldi (#1143, #1154). **İlk satın almada adetli ek şube hakkı** seçilebiliyor (#1121); admin hesaba **aylık ek ruhsat okuma hakkı** verebiliyor (#1113). Dış Alım ve teknisyen fotoğrafında telefonda **galeriden seçim** açıldı (#1161, #1165). Telefonda 3B araçta **dokunarak hasar seçimi** düzeldi, bölüm "Araç Görselleri" oldu (#1164). Ana sitede bilinmeyen adresler **404** dönüyor (#1158). **1 geriye uyumlu migration.** Elle eklenecek env yok.

## 0.20.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.20.0 | Ek şube hakkı, ek özelliği dönem sonunda iptal, ilk satın almada ek özellik, Ruhsat OCR adil kullanım | [v0.20.0](./docs/releases/v0.20.0.md) |

0.20.0 öne çıkanlar: **ek şube hakkı** adetle satın alınıyor ve yenilemede adet × fiyat tahsil ediliyor (#1050, #1087). Ek özellik **dönem sonunda self-servis iptal** edilebiliyor ve geri alınabiliyor (#1052), **ilk satın almada paketle birlikte** seçilebiliyor (#1053), fiyatları landing ve `/fiyatlar`'da görünüyor (#1054). **Ruhsat OCR adil kullanımı** hesap başına ayda 1.000 tarama; önbellek sayılmıyor, sınırda elle giriş açık (#1051). Şube/hesap tutarlılığında da düzeltmeler var: dönemi biten şube hesap aktifken çıkışa atılmıyor, kaymış şube kendiliğinden onarılıyor, satır kilidi sırası tek yardımcıda (#1096, #1108, #1127). Araç kabulünde **fotoğraf isteğe bağlı** oldu (#1117), ortak bileşenlere hareket dili geldi (#1103, #1104). **3 geriye uyumlu migration.** Elle eklenecek env yok. Operasyon adımı: prod'da `/api/cron/billing` zamanlaması (#1120).

## 0.19.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.19.1 | Hotfix: ekip işlemleri "Maximum call stack size exceeded" (#1107) | [v0.19.1](./docs/releases/v0.19.1.md) |
| 0.19.0 | Ek özellik satışı ve yenilemede tahsilat, tek paket ₺1.499, e-santral tasarımı, teknisyen kiosk ekranı | [v0.19.0](./docs/releases/v0.19.0.md) |

0.19.0 öne çıkanlar: tek paket **Servis Paketi ₺1.499** (#782); ek özellikler atölye bazında (#827), **uygulama içinden satın alınır** ve katalog kotası hesap genelinde paylaşılır (#829); **paket yenilemesi satın alınmış ek özellikleri de tahsil eder** (#1049). Uygulama **e-santral tasarım diline** geçti (kabuk, araç kabulü detayı tek sayfa, ortak sayfa başlığı). Teknisyen **kiosk ana ekranı ve iş ekranı** (#1035, #1036), iş emri başına tek açık işçilik oturumu (#1062). Tarih/saat her yerde **Türkiye saatiyle** (#861, #874). **4 geriye uyumlu migration.** Elle eklenecek env yok. Deploy sonrası RDS snapshot + `bun run db:backfill-order-grand-total`.

## 0.18.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.18.0 | GetirBakım webhook alıcısı (sözleşme v2.3) | [v0.18.0](./docs/releases/v0.18.0.md) |

0.18.0 öne çıkanlar: GetirBakım'ın sipariş/iade webhook'ları **sözleşme v2.3** başlıkları ve `v1=` HMAC imzasıyla karşılanıyor; sipariş durumu yoklamayla aynı yoldan uygulanıyor, eski durum yenisini ezmiyor, tekrar gelen olay yok sayılıyor; yoklama yedek olarak duruyor (#767). **Migration YOK.** Elle eklenecek env yok (`GETIRBAKIM_WEBHOOK_SECRET` prod'da tanımlı, deploy workflow'u `GETIRBAKIM_WEBHOOK_SECRET_ARN`'den yazar).

## 0.17.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.17.0 | GetirBakım siparişi açık + sözleşme v2.0, parça aramasında araca uyanlar önce, katalogdan stok kartı, WhatsApp kaldırıldı | [v0.17.0](./docs/releases/v0.17.0.md) |

0.17.0 öne çıkanlar: GetirBakım satın alma istemcisi **partner sipariş sözleşmesi v2.0**'a taşındı (teslimat adresi atölye profilinden, webhook yerine durum çekme, kesin retlerde yerel denemenin bırakılması; #752) ve GetirBakım'ın **sipariş alımını durdurma** kodu (`503 ORDER_INTAKE_PAUSED`) tanınıyor (#758). İş emri parça aramasında **araca uyan GetirBakım ürünleri önde ve rozetli**, "Yalnız bu araca uyanlar" anahtarı eklendi, arama sınırı 120/dk (#756). **GetirBakım siparişi prod'da açılıyor**; B2B iskontosu GetirBakım panelinden yönetiliyor ve deploy'suz yansıyor (#762). Stok kartı **katalogdan açılabiliyor** (#745), dış işçilikte **alış/satış ve kâr marjı** ayrıldı (#750). **WhatsApp Business API kaldırıldı**, teslim kodu SMS ile gidiyor (#747). **Migration YOK.** Elle eklenecek env yok (`GETIRBAKIM_ORDER_API_KEY` deploy workflow'u ekler).

## 0.16.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.16.1 | Public sayfalarda hydration hatası, salt-okunur ekip listesi, GetirBakım araması | [v0.16.1](./docs/releases/v0.16.1.md) |
| 0.16.0 | Çoklu şube, ekip bazlı izinler, Attio tarzı arayüz, 3B hasar modeli | [v0.16.0](./docs/releases/v0.16.0.md) |

0.16.1 öne çıkanlar: Public sayfalardaki **React #418** hydration hatası giderildi — kök neden Cloudflare'in e-posta gizlemesiydi, public adresler artık `email_off` kaçışıyla basılıyor (#735). **Ekip listesi salt okunur** oldu: varsayılan ekipler artık yalnız `team.manage` yetkili ve taklit modunda olmayan kullanıcı ayarları açtığında oluşuyor, salt-okunur taklitte kiracıya yazma kapandı (#736). GetirBakım'da **başarısız arama önbelleğe yazılmıyor** (#739) ve prod zaman aşımı 10 sn olarak deploy workflow'una sabitlendi (#741). **Migration YOK.** Yeni env yok (`GETIRBAKIM_TIMEOUT_MS` prod'da zaten tanımlı).

0.16.0 öne çıkanlar: **çoklu şube** (`Organization` + `WorkshopMembership`, şube değiştirici, Premium'a kapılı şube oluşturma; şube değişimi üyeliği sunucuda doğrular, taklit modunda engelli) ve **ekip bazlı izinler** (yönetici kendisinde olmayan izni veremez, ekip izni yalnız kendi şubesinde geçerli). Uygulamanın tamamı Attio tarzı yeni arayüze taşındı: ayarlar kabuğu, yan menü, dashboard, analitik, iş emri listesi (yenilemesiz filtreler, korunan tablo durumu) ve diyalog tabanlı detay düzenleme. İş emrinde **3B hasar modeli** ve yeniden tasarlanan **Kanıt sekmesi**. Faturalandırma kullanım ve krediyi gösteriyor — **fiyat değişikliği yok**. GetirBakım sipariş pilotu ayrı anahtar arkasında, prod'da kapalı. **Migration VAR** (4, hepsi ekleyici; şube migration'ı mevcut atölye/kullanıcıları birebir backfill eder). **Zorunlu yeni env yok.**

## 0.15.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.15.0 | `/admin` üyeliği veritabanına ve gerçek rollere taşındı; sıfır marjla faturalanan parça görünür oldu | [v0.15.0](./docs/releases/v0.15.0.md) |

0.15.0 öne çıkanlar: **`/admin` üyeliği `ADMIN_EMAILS` env allowlist'inden `PlatformAdmin` tablosuna taşındı** (BAK-93) — personel eklemek/çıkarmak artık ECS task-def düzenlemesi ve redeploy istemiyor, `can()` her yetkiye `true` dönmüyor (`founder | support | finance | readonly` matrisi tek yerde, `/admin/actions.ts` içindeki 9 kapısız mutasyon yeteneğe bağlandı), ve **açık bir yönetici oturumu nihayet kesilebiliyor** (`sessionsValidFrom` + çerezdeki yeni `authenticatedAt` damgası; giriş tek noktadan `establishSession`'dan geçiyor). Kilitlenmeye karşı üç katman var: tablo boşken `ADMIN_EMAILS` bootstrap'ı ilk gireni `founder` olarak tabloya yazar, son aktif kurucu düşürülemez, ve `sessionsValidFrom` NULL iken deploy anında hiçbir oturum düşmez; `ADMIN_EMAILS`'in **bildirim alıcısı** olarak kullanımı değişmedi. İş emri tarafında **sessizce sıfır marjla faturalanan parça görünür oldu** (BAK-91): "Parça Aldım" ile girilen tutar alış fiyatı olduğu hâlde satış fiyatına birebir kopyalanıyordu — artık satış alışa eşitse kehribar, altındaysa kırmızı, alış fiyatı satırda hep okunur ve liste üstünde toplu hatırlatma var; kural engelleyici değil, eksik olan görünürlüktü ve hesaplama/toplam/kayıt yoluna dokunulmadı. Landing redesign'ın son fazı (BAK-82) ölçülmemiş metrik bandını ve yinelenen bölümü kaldırdı, hero klavye sırasını düzeltti, karanlık mod axe ihlallerini sıfırladı ve **mobil yakınlaştırmayı geri açtı** (`maximumScale: 1` kalktı). Yönetici konsolunun **iş yeri listesi sunucuda aranır oldu** (BAK-95): tüm tabloyu çeken tek `findMany` gitti, arama atölye adı veya herhangi bir üyenin e-postasında çalışıyor, filtreler beyaz listeye karşı doğrulanıyor, liste durumu paylaşılabilir `searchParams`'ta ve sıralama SQL'e taşındı (Postgres enum sırasına bağlandığı için teste bağlandı). Landing ask bar **varsayılanı kapalı** `LANDING_ASSISTANT_AI` bayrağı arkasında corpus-grounded AI yanıtı verebiliyor (BAK-92) — yanıt yalnız geçerli kaynak varsa gösteriliyor, hata/zaman aşımı/hız limiti deterministik davranışa düşüyor, **prod'da bayrak kapalı geldiği için davranış değişmiyor**. Ops tarafında `ADMIN_EMAILS`'in gerçek kaynağının SSM olduğu kayda geçti (#394). **Migration VAR** — tek migration, yalnız ekleyici (`AdminRole` enum + `PlatformAdmin` tablosu), mevcut veriye dokunmuyor. **Yeni env:** `LANDING_ASSISTANT_AI` (varsayılan `off`, prod'da ayarlanması gerekmiyor).

## 0.14.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.14.1 | Canlı destekte yeni mesaj yöneticiye e-posta ile bildiriliyor | [v0.14.1](./docs/releases/v0.14.1.md) |
| 0.14.0 | Canlı destek, servisler arası araç geçmişi, ruhsat/şase okuma, KDV modeli yeniden kuruldu | [v0.14.0](./docs/releases/v0.14.0.md) |

0.14.1 öne çıkanlar: v0.14.0 canlı destek masasını yayına almıştı ama **kimse yeni mesajdan haberdar olmuyordu** — yanıt verebilmek için birinin `/admin/live-chat` sekmesini açık tutması gerekiyordu, yani sayfadaki "genelde birkaç dakika içinde yanıtlıyoruz" sözünün fiilî karşılığı yoktu. Artık ziyaretçi yeni bir görüşme açtığında ya da yanıtsız bir bekleyiş başlattığında `ADMIN_EMAILS` adreslerine e-posta gidiyor (mesaj metni, iletişim bilgisi, hangi sayfadan yazdığı, gelen kutusuna buton; mesai dışı görüşmeler konu satırında ayrışıyor). Ziyaretçi düşüncesini üç satıra bölerse üç e-posta gitmiyor — karar saf ve test edilebilir bir fonksiyonda (`startsNewBurst`: yeni görüşme, temsilci yanıtı sonrası ilk mesaj, ya da 15 dk sessizlik). Gönderim best-effort, hiçbir koşulda ziyaretçinin mesajını düşürmüyor; `sendSystemEmail` yerine `sendEmailDirect` kullanılıyor çünkü o yol `workshopId` zorunlu isteyip destek trafiğini rastgele bir kiracının İletişim Kayıtları ekranına düşürürdü (#194 sızıntı sınıfı) — takas, iletişim kaydı tutulmaması. Ayrıca **tutamadığımız bir söz geri alındı:** çevrimdışı metni "size buradan **ve e-posta ile** dönüş yapalım" diyordu, sistem ziyaretçiye hiç e-posta göndermiyordu; varsayılan düzeltildi (**prod satırı DB'de, `/admin/live-chat/settings` üzerinden elle düzeltilmeli**). CI tarafında app-dev deploy'u `[deploy-dev]` işaretçisine bağlandı — Actions faturasının %73'ünü yiyen kalem, aylık ~4.560 dk → ~1.375 dk; ve branch protection kurulduğu için "hiçbir dal korumalı değil" diyen tüm dokümanlar gerçek duruma çekildi. **Migration YOK.**

0.14.0 öne çıkanlar: **aracın ve parçanın kimliğini elle yazma dönemi kapandı** — ruhsat artık iş emri sihirbazının her yolunda okutulabiliyor ve şase kamerayla taranıyor (girilen plaka/şase ruhsattan farklıysa **üzerine yazılmaz**, fark uyarı olarak gösterilir); bir plaka birden çok serviste kayıtlıysa geçmişi görünür hâle geldi — kişisel veri **varsayılan olarak maskeli**, maskeyi kaldıran şey ruhsatın o serviste okutulmuş olması (`VehicleHistoryGrant`), **fiyat hiçbir koşulda servisler arası çıkmaz** ve bu iki testle kapıya bağlı; dışarıdan alınan parçanın numarası TecDoc / BakımX / stok kataloglarında aranıp tek tıkla eşleştiriliyor (yalnız `tecdocArticleId` bağı kurulur — `partId` yazmak stok düşümü tetiklerdi). **Para tarafı:** KDV modeli baştan kuruldu — varsayılan KAPALI, girilen tutar her zaman net (₺100 giren ₺83,33 okumuyor artık), kalem tablosunun "Toplam" sütunu KDV dahil okunuyor ve müşteriye giden özet/PDF/WhatsApp çıktıları nihayet indirim + KDV kırılımını basıyor. **Parça talepleri** iptal/düzenleme kararı kazandı ve karara bağlanmamış talep varken araç teslim edilemiyor (eskiden teslim sonrası emir kilitlendiği için talep sonsuza kadar askıda kalıyordu); dış alım kaydı teknisyen ekranından silinebiliyor. Ayrıca **BakımX'in kendi canlı destek masası** devreye girdi (ziyaretçi widget'ı + çalışma saatleri + `/admin` gelen kutusu; ECS'te ortak pub/sub olmadığı için bilinçli olarak yoklama, SSE değil), `/register` 4 adımlı sihirbaza dönüştü ve landing Faz 1-3 (duyuru barı, itiraz kart şeridi, hero ask bar) yayına girdi. **Migration VAR** (4 migration: canlı destek tabloları, `includeVat` varsayılanı, `VehicleHistoryGrant`, parça talebi iptali).

> **0.13.0 neden yok:** `v0.13.0` tag'i hiçbir zaman `dev`'e ya da `main`'e girmemiş bir dala (`17083f3`) işaret ediyordu ve GitHub'da yanlışlıkla "Latest" görünüyordu; tag ile release silindi. Aynı tag adını farklı bir commit için yeniden kullanmak, tag'i daha önce fetch etmiş her klonda kalıcı karışıklık bırakacağı için numarada boşluk bırakıldı. v0.14.0 ayrıca v0.12.0'dan beri `main`'e tag'lenmeden girmiş içeriği de (PR #364 release partisi) devralır.

## 0.12.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.12.0 | Deneme/abonelik bitişi artık paywall: oturum kapanıyor, giriş `/checkout`'a düşüyor | [v0.12.0](./docs/releases/v0.12.0.md) |

Öne çıkanlar: **süresi bitmiş plan artık salt-okunur mod değil, gerçek bir paywall** — eskiden kullanıcı kırmızı bantla panelde dolaşmaya devam ediyordu ("Verileriniz görüntülenebilir"), artık oturumu kapatılıyor ve girişten sonra doğrudan `/checkout`'a düşüyor. Kapsam üç durum: `trial_expired` + `subscription_expired` + `subscription_inactive` (`isPlanExpiredLock`). Çıkış **middleware'de** yapılıyor çünkü bir Server Component cookie yazamaz; bu aynı zamanda RSC soft-navigation'ı da kapsar ve yeni bir `GET` çıkış yüzeyi açmaz. İki döngü koruması: cookie temizlenmezse `/login → /dashboard → /login` sonsuzlaşıyordu, ve `/checkout`'un bekleyen siparişte `/billing`'e (yani `(app)` grubuna) yönlendirmesi kilitli iş yerinde döngü demekti — kilitliyse bekleyen sipariş satır içi gösteriliyor. Kurucu **impersonation muaf** (yoksa admin'in kendi oturumu düşer). Sunucu tarafı yazma kilidi (`assertWriteAccess`) aynen duruyor. Düzeltme: iş emri/teklif/randevu listelerindeki "Düzenle" aksiyonu gerçekten düzenlemeyi açıyor. Ops: `bun run db:prod-reset` ile kiracı verisi sıfırlama script'i geldi — global katalogları korur, `--confirm` kapılı, DB URL'ini dosyadan okur ve hiçbir otomatik akıştan çağrılmaz. **Migration YOK.**

## 0.11.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.11.0 | Teknisyen iş takibi, fiyatsız kalemle teslim engeli, katalog parça kimliği kilidi | [v0.11.0](./docs/releases/v0.11.0.md) |

Öne çıkanlar: **teknisyen ile ofis arasındaki döngü kapandı** — kontrol listesi teknisyene atama anında sistem şablonundan otomatik üretiliyor ve zorunlu maddeler işe başlama + tamamlama kapılarına bağlandı; iş emrindeki her parça/işçilik kalemi "yapıldı" olarak işaretlenebiliyor (`ServiceOrderItem`'da tek gerçek kaynak); parça talebi artık araca-uygun TecDoc katalogundan seçiliyor ve ofisteki yeni **Parça Talepleri paneli** talebi tek tıkla kaleme çeviriyor (`convertedAt` ile kalıcı gate). **Para bütünlüğü:** fiyatı hiç girilmemiş kalem varken araç teslim edilemiyor artık — teslimden sonra iş emri kilitlendiği için o tutar kalıcı eksik kalıyordu; **0 TL geçerli fiyattır** ve engellemez. Katalogdan seçilen parçanın ad/kod/marka/kategori bilgisi kilitlendi. Güvenlik: `parts_request_converted` olayı genel paylaşım ve pasaporttan gizlendi. Arayüz: toast'lar mobil alt navigasyonun üstüne alındı (46px örtüşme). Geliştirici tarafında SSM tüneli artık kendini onarıyor (keepalive + süpervizör; düşen tünel uygulama hatası gibi görünüyordu). **Migration VAR** (iki migration, 8 kolon + 2 indeks + 1 FK).

## 0.10.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.10.0 | Katalog seed pipeline'ı onarıldı, parça detayı modalı, Contabo emekliliği, büyük temizlik | [v0.10.0](./docs/releases/v0.10.0.md) |

Öne çıkanlar: her deploy'da koşan **araç kataloğu seed adımı, eklendiği 2026-07-24'ten beri hem prod hem dev'de sessizce başarısızdı** (non-blocking olduğu için yalnız bir uyarı satırı bırakıyordu). Üst üste üç kusur çıktı ve her biri bir öncekini çözünce göründü: RDS TLS doğrulaması (`self-signed certificate in certificate chain`, P1011) → fixture'ların tamamının belleğe alınması → 512 MB'lık one-off task'ın OOM ile öldürülmesi (exit 137). Katalog prod'a elle yüklendiği için kullanıcıya yansımıyordu; bozuk olan **kendi kendini iyileştirme**ydi. Yeni özellik: iş emri parça satırında **Parça Detayı modalı** (teknik özellikler, OEM/EAN, "bu araca uygun" rozeti, muadiller — parça başına tek faturalı çağrı). **Contabo dönemi kapandı** (VPS workflow'u, compose'u ve script'leri kaldırıldı; rollback artık ECS task-def geri alımı) ve dokümanlar `docs/` altında toplandı. Büyük temizlik: erişilemeyen bileşenler, **6 ulaşılamaz API rotası** (auth'lu ama ölü saldırı yüzeyi, dördü mutasyon yapıyordu), emekli PaddleOCR sidecar'ı, hiç devreye alınmamış `@react-pdf/renderer` hattı (paket düştü) ve `src/components/app` yığınının domainlere bölünmesi. Net −3378 satır. Migration yok.

## 0.9.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.9.1 | Parça araması marka ve kategori adını da kapsıyor | [v0.9.1](./docs/releases/v0.9.1.md) |
| 0.9.0 | Parça veri boru hattı onarımı, prefetch tetikleme, deterministik Docker build | [v0.9.0](./docs/releases/v0.9.0.md) |

0.9.0 öne çıkanlar: katalog parçaları **veritabanına yazılamıyordu** (5 sn transaction sınırı → sessiz rollback) — `createMany` ile düzeltildi + backfill script'i; parça araması Türkçe harflerde eşleşmiyordu; **prefetch tetikleme** araç kaydı anına ve Parça sekmesine genişledi; teknisyen yönetimi Ayarlar → Ekip'e taşındı; VIN'den araç tanıma **Pro pakete bağlandı**; Docker build'i lockfile'ı hiç uygulamıyordu → `bun install --frozen-lockfile`. Migration yok.

## 0.8.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.8.0 | İş emri kullanılabilirliği: birleşik parça composer, usta atama, üç katmanlı başlık | [v0.8.0](./docs/releases/v0.8.0.md) |

Öne çıkanlar: parça ekleme tek arama kutusuna indi + parça kutusu fotoğrafından OCR önerisi; **ustaya atama görünür hale geldi** (liste filtresi + mobil kart dahil); iş emri başlığı kimlik/durum/aksiyon olarak üç katmana ayrıldı; üst çubukta canlı global araç/müşteri araması; mobil sticky dip CTA barları kaldırıldı; araç kataloğu her deploy'da kendini seed'liyor. Migration yok.

## 0.7.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.7.0 | Canlı kartlı ödeme (TAMI), TecDoc parça kataloğu + VIN, Claude Vision OCR | [v0.7.0](./docs/releases/v0.7.0.md) |

Öne çıkanlar: **canlı kartlı ödeme (TAMI sanal POS)** — abonelik + kayıtta 1 TL 3DS ön provizyonla kart doğrulama gerçek merchant üzerinden; araca uygun **TecDoc parça seçici** + VIN→araç çözümleyici; ruhsat OCR **Claude Vision (Sonnet 5)**'a geçti (PaddleOCR sidecar emekli) + byte-hash dedup; iş emri **İşlem Geçmişi** (AuditLog). 7 migration.

## 0.6.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.6.1 | intake→orders birleşik akışı, PaddleOCR sidecar, AI advisor Claude göçü | tag `v0.6.1` |
| 0.6.0 | Onay→teslim & birleşik iş emri, para kuruş modeli, katalog/admin/e-posta | [v0.6.0](./docs/releases/v0.6.0.md) |

Öne çıkanlar: müşteri onayı kabulden **teslime** taşındı (iş emri direkt başlar) + WhatsApp (wa.me) gönder; birleşik iş emri akışı + teslim OTP; para modeli **Int kuruş/bps** + sunucu-otoriter toplamlar; DB tabanlı marka/model kataloğu; admin impersonation + işletme bazlı feature flag; transactional onay e-postaları; iş emri adımında plaka OCR; ruhsat tarayıcı sadeleştirme; landing redesign. 5 migration.

## 0.5.x

| Sürüm | Başlık | Not |
|---|---|---|
| 0.5.16 | Premium checkout sihirbazı | [v0.5.16](./docs/releases/v0.5.16.md) |
| 0.5.15 | Tarayıcı bellek düzeltmesi (OpenCV) | [v0.5.15](./docs/releases/v0.5.15.md) |
| 0.5.14 | Deploy senkron & landing | [v0.5.14](./docs/releases/v0.5.14.md) |
| 0.5.13 | Billing/satın alma akışı & release pipeline | [v0.5.13](./docs/releases/v0.5.13.md) |
| 0.5.12 | Ruhsat tarayıcı (OpenCV) & teknik borç | [v0.5.12](./docs/releases/v0.5.12.md) |
| 0.5.11 | Temiz URL'ler & AI gating | [v0.5.11](./docs/releases/v0.5.11.md) |
| 0.5.10 | RBAC/ekipler, admin & billing temeli | [v0.5.10](./docs/releases/v0.5.10.md) |
| 0.5.9 | Migration baseline & para tutarlılığı | [v0.5.9](./docs/releases/v0.5.9.md) |
| 0.5.8 | Tenant izolasyonu sertleştirme | [v0.5.8](./docs/releases/v0.5.8.md) |
| 0.5.7 | Üretim güvenlik bloklayıcıları | [v0.5.7](./docs/releases/v0.5.7.md) |
| 0.5.6 | Marka varlıkları & intake cilası | [v0.5.6](./docs/releases/v0.5.6.md) |
| 0.5.5 | Self-hosted yığına geçiş | [v0.5.5](./docs/releases/v0.5.5.md) |
| 0.5.0–0.5.4 | İletişim, billing/collections, ayarlar, UX | [docs/releases/](./docs/releases/) |

## Daha eski sürümler
v0.0.1 – v0.4.2 notları [`docs/releases/`](./docs/releases/) altındadır.
