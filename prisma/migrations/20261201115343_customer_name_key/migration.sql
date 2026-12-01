-- #1250: boşluk / Türkçe harf duyarsız müşteri adı araması için saklanan anahtar.
-- #1238 her aramada atölyenin tüm müşterilerinde dört kolonu ayrı ayrı
-- katlıyordu; artık katlama yazımda bir kez yapılır ve arama tek kolonda
-- `LIKE '%anahtar%'` olur.
--
-- Kolonu uygulama değil bu tetikleyici doldurur: müşteri yazan her yol (form,
-- ruhsat onayı, birleştirme, script, seed) ayrı ayrı güncellenmek zorunda
-- kalmaz ve uygulamanın gönderdiği değer her yazımda ezilir.
ALTER TABLE "Customer" ADD COLUMN "nameKey" TEXT NOT NULL DEFAULT '';

-- `src/lib/customers/name-search.ts` içindeki NAME_FOLD_FROM / NAME_FOLD_TO ile
-- birebir aynı tablo (name-search.test.ts bu dosyayı tarayıp karşılaştırır).
-- `translate` `lower`dan ÖNCE gelir: `lower('İ')` veritabanı locale'ine bağlıdır.
CREATE FUNCTION "customer_name_fold"(v text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace(lower(translate(coalesce(v, ''), 'İIıŞşĞğÜüÖöÇçÂâÎîÛû', 'iiissgguuooccaaiiuu')), '[^a-z0-9]', '', 'g')
$$;

-- Alanlar boşlukla ayrılır: boşluk [a-z0-9] dışında kaldığından bir sorgu
-- anahtarı iki alanın sınırından geçerek eşleşemez — `nameKey LIKE '%k%'`,
-- dört alanın katlanmış hâllerinden herhangi birinde `LIKE '%k%'` ile aynıdır.
CREATE FUNCTION "customer_set_name_key"() RETURNS trigger AS $$
BEGIN
  NEW."nameKey" := "customer_name_fold"(NEW."fullName") || ' ' ||
                   "customer_name_fold"(NEW."companyName") || ' ' ||
                   "customer_name_fold"(coalesce(NEW."firstName", '') || coalesce(NEW."lastName", '')) || ' ' ||
                   "customer_name_fold"(NEW."contactName");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- `UPDATE OF <kolonlar>` bilinçli olarak YOK: kolona doğrudan yazan bir UPDATE
-- de anahtarı yeniden hesaplatmalı.
CREATE TRIGGER "Customer_set_name_key"
BEFORE INSERT OR UPDATE ON "Customer"
FOR EACH ROW EXECUTE FUNCTION "customer_set_name_key"();

-- Backfill: atanan değer önemsiz, tetikleyici her satırın anahtarını hesaplar.
-- `updatedAt` Prisma'nın (@updatedAt) alanıdır, bu UPDATE ona dokunmaz.
UPDATE "Customer" SET "nameKey" = '';
