-- #1051: ruhsat OCR adil kullanım ölçümü. Her okumanın akışı (`scanType`) ve
-- byte-hash dedup'tan dönüp dönmediği (`cacheHit`) saklanır; aylık sayım yalnız
-- `registration` + `cacheHit = false` satırlarını sayar.
-- `scanType` bilinçli olarak NULL olabilir ve varsayılanı yoktur: dağıtım
-- sırasında eski görevlerin yazdığı satırlar yanlış türle etiketlenmesin.

-- CreateEnum
CREATE TYPE "OcrScanType" AS ENUM ('registration', 'plate', 'vin', 'part_box');

-- AlterTable
ALTER TABLE "OcrLog" ADD COLUMN     "cacheHit" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "scanType" "OcrScanType";

-- CreateIndex
CREATE INDEX "OcrLog_workshopId_scanType_createdAt_idx" ON "OcrLog"("workshopId", "scanType", "createdAt");

-- Backfill: mevcut satırların türü yazıldıkları rotanın izinden çıkarılır.
--  * /api/vin/scan     → imageHash 'vin:' önekli; mock satırında imageHash NULL,
--                        extractedJson '{"vin":"<17 hane>","confident":…}'
--  * /api/parts/ocr    → imageHash 'partbox:' önekli; mock satırında NULL,
--                        extractedJson '{"partName":…'
--  * /api/plate/scan   → imageHash hiç yazılmaz, extractedJson '{"plate":"<plaka>",…}'
--  * /api/smart-capture/ocr (ruhsat) → extractedJson '{"plate":{"value":…},…}'
-- Hiçbir kalıba uymayan satır NULL kalır (bilinmiyor = sayılmaz).
UPDATE "OcrLog" SET "scanType" = 'vin'      WHERE "imageHash" LIKE 'vin:%';
UPDATE "OcrLog" SET "scanType" = 'part_box' WHERE "imageHash" LIKE 'partbox:%';
UPDATE "OcrLog" SET "scanType" = 'part_box' WHERE "scanType" IS NULL AND "extractedJson" LIKE '{"partName":%';
UPDATE "OcrLog" SET "scanType" = 'vin'      WHERE "scanType" IS NULL AND "extractedJson" LIKE '{"vin":"%';
UPDATE "OcrLog" SET "scanType" = 'plate'    WHERE "scanType" IS NULL AND "imageHash" IS NULL AND "extractedJson" LIKE '{"plate":"%';
UPDATE "OcrLog" SET "scanType" = 'registration' WHERE "scanType" IS NULL AND "extractedJson" LIKE '{"plate":{%';

-- Cache hit'ler: üç dedup'lı rota da 'ocr_capture' denetim kaydının
-- metadataJson'ına '"cacheHit":true' yazar (entityType 'OcrLog', entityId = satır).
UPDATE "OcrLog" o SET "cacheHit" = true
FROM "AuditLog" a
WHERE a."entityType" = 'OcrLog'
  AND a."action" = 'ocr_capture'
  AND a."entityId" = o."id"
  AND a."metadataJson" LIKE '%"cacheHit":true%';
