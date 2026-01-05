-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "IntentStatus" ADD VALUE 'SETTLING';
ALTER TYPE "IntentStatus" ADD VALUE 'SETTLED';

-- AlterTable
ALTER TABLE "PaymentIntent" ADD COLUMN     "confirmedAt" TIMESTAMP(3),
ADD COLUMN     "confirmedBlock" INTEGER,
ADD COLUMN     "failureReason" TEXT,
ADD COLUMN     "fromAddress" TEXT,
ADD COLUMN     "receivedValueWei" TEXT,
ADD COLUMN     "requiredValueWei" TEXT,
ADD COLUMN     "settledAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "PaymentIntent_merchantId_createdAt_idx" ON "PaymentIntent"("merchantId", "createdAt");
