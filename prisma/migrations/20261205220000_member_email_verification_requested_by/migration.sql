-- AlterTable
ALTER TABLE "MemberEmailVerification" ADD COLUMN     "requestedById" TEXT;

-- CreateIndex
CREATE INDEX "MemberEmailVerification_requestedById_idx" ON "MemberEmailVerification"("requestedById");

-- AddForeignKey
ALTER TABLE "MemberEmailVerification" ADD CONSTRAINT "MemberEmailVerification_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
