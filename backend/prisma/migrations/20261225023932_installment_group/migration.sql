-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN     "installmentGroupId" TEXT;

-- CreateIndex
CREATE INDEX "Transaction_userId_installmentGroupId_idx" ON "Transaction"("userId", "installmentGroupId");
