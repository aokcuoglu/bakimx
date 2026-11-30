-- AlterTable
ALTER TABLE "Workshop" ADD COLUMN     "ocrExtraScans" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "ocrExtraScansMonth" TIMESTAMP(3);
