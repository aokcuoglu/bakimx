-- #1050: ek şube hakkı. Mevcut şubeler ücretsiz devredilir (grandfather):
-- her kuruluşun hesap atölyesi (en eski müşteri atölyesi, eşitlikte en küçük id)
-- mevcut şube sayısı kadar hak alır; ücretli kısım 0.
ALTER TABLE "Workshop" ADD COLUMN "extraBranchSlots" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "Workshop" ADD COLUMN "paidBranchSlots" INTEGER NOT NULL DEFAULT 0;

UPDATE "Workshop" w
SET "extraBranchSlots" = c.cnt - 1
FROM (
  SELECT DISTINCT ON ("organizationId") "id", "organizationId"
  FROM "Workshop"
  WHERE "kind" = 'customer' AND "organizationId" IS NOT NULL
  ORDER BY "organizationId", "createdAt", "id"
) acc
JOIN (
  SELECT "organizationId", COUNT(*)::int AS cnt
  FROM "Workshop"
  WHERE "kind" = 'customer' AND "organizationId" IS NOT NULL
  GROUP BY "organizationId"
) c ON c."organizationId" = acc."organizationId"
WHERE w."id" = acc."id" AND c.cnt > 1;
