-- #1251: atölye başına rakamlara indirgenmiş vergi no tekil (tüm müşteri tipleri).
-- Kısmi + ifade dizini Prisma şemasında ifade edilemez; ham SQL bilinçlidir.
-- Koşul isMeaningfulNumber (src/lib/customers/duplicates.ts) ile birebir:
-- en az 10 hane ve tümü aynı rakam değil (0000000000 gibi yer tutucular hariç).
--
-- Ön kontrol: mükerrer varsa dizin zaten kurulamaz; Postgres'in kendi hatası
-- atölye kimliği ve vergi numarasını loga basar (repo ve Actions logları
-- public), bu yüzden önce yalnız grup SAYISI raporlanıp migration durdurulur.
-- Mükerrerler /customers/duplicates (#1237) ile birleştirilir, sonra yeniden
-- deploy edilir.
-- Kurtarma (P3018 → P3009, migrate resolve --rolled-back): docs/database.md › Vergi no dizini: sürüm öncesi kontrol ve kurtarma
DO $$
DECLARE dup_groups integer;
BEGIN
  SELECT count(*) INTO dup_groups FROM (
    SELECT 1 FROM "Customer"
    WHERE length(regexp_replace("taxNumber", '[^0-9]', '', 'g')) >= 10
      AND regexp_replace("taxNumber", '[^0-9]', '', 'g') !~ '^([0-9])\1+$'
    GROUP BY "workshopId", regexp_replace("taxNumber", '[^0-9]', '', 'g')
    HAVING count(*) > 1
  ) g;
  IF dup_groups > 0 THEN
    RAISE EXCEPTION '#1251: % mukerrer vergi no grubu var; once /customers/duplicates ile birlestirin', dup_groups;
  END IF;
END $$;

CREATE UNIQUE INDEX "Customer_workshopId_taxNumberDigits_key"
  ON "Customer" ("workshopId", (regexp_replace("taxNumber", '[^0-9]', '', 'g')))
  WHERE length(regexp_replace("taxNumber", '[^0-9]', '', 'g')) >= 10
    AND regexp_replace("taxNumber", '[^0-9]', '', 'g') !~ '^([0-9])\1+$';
