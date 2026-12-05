-- CreateTable
CREATE TABLE "MemberEmailVerification" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "previousEmail" TEXT,
    "tokenHash" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastSentAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "MemberEmailVerification_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MemberEmailVerification_userId_key" ON "MemberEmailVerification"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "MemberEmailVerification_tokenHash_key" ON "MemberEmailVerification"("tokenHash");

-- CreateIndex
CREATE INDEX "MemberEmailVerification_email_idx" ON "MemberEmailVerification"("email");

-- AddForeignKey
ALTER TABLE "MemberEmailVerification" ADD CONSTRAINT "MemberEmailVerification_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
