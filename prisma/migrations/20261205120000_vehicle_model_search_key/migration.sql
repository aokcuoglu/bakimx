-- #1343: araç modeli araması uygulamada 2000 satırlık tarama yerine saklanan,
-- katlanmış bir anahtarda yapılır (#1308'in bellek içi süzmesi büyük markalarda
-- 2000. satırdan sonrasını görmüyordu).
--
-- Anahtarı uygulama değil tetikleyici doldurur (Customer.nameKey, #1250 ile aynı
-- yol): model yazan her yol — katalog içe aktarma (createMany), seed, elle SQL —
-- ayrı ayrı güncellenmek zorunda kalmaz. Rolling deploy güvenli: eski kod kolonu
-- hiç yazmaz/okumaz, DEFAULT '' + tetikleyici satırı yine doldurur.
ALTER TABLE "vehicle_models" ADD COLUMN "search_key" TEXT NOT NULL DEFAULT '';

-- `src/lib/catalog/model-search.ts` içindeki MODEL_FOLD_FROM / MODEL_FOLD_TO ile
-- birebir aynı tablo (model-search.test.ts bu dosyayı tarayıp karşılaştırır) ve
-- `normalizePartSearchTerm` ile aynı sonuç. `translate` `lower`dan ÖNCE gelir:
-- `lower('İ')` / `lower('É')` veritabanı locale'ine bağlıdır (C locale'de ASCII
-- dışını küçültmez), tablo ise bağlı değildir. Büyük harfli karşılıklar tabloda
-- bu yüzden ayrıca yazılı; ASCII `I` de açık (tr_TR ctype'ta `lower('I')` = `ı`).
CREATE FUNCTION "vehicle_model_fold"(v text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT regexp_replace(lower(translate(coalesce(v, ''), 'çğıöşüâîûêôáéíóúàèìòùäëïÿñÇĞÖŞÜÂÎÛÊÔÁÉÍÓÚÀÈÌÒÙÄËÏŸÑİI', 'cgiosuaiueoaeiouaeiouaeiyncgosuaiueoaeiouaeiouaeiynii')), '[^a-z0-9]', '', 'g')
$$;

CREATE FUNCTION "vehicle_models_set_search_key"() RETURNS trigger AS $$
BEGIN
  NEW."search_key" := "vehicle_model_fold"(NEW."name");
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- `UPDATE OF <kolonlar>` bilinçli olarak YOK: kolona doğrudan yazan bir UPDATE
-- de anahtarı yeniden hesaplatmalı.
CREATE TRIGGER "vehicle_models_set_search_key"
BEFORE INSERT OR UPDATE ON "vehicle_models"
FOR EACH ROW EXECUTE FUNCTION "vehicle_models_set_search_key"();

-- Backfill (idempotent): atanan değer önemsiz, tetikleyici her satırın anahtarını hesaplar.
UPDATE "vehicle_models" SET "search_key" = '';
