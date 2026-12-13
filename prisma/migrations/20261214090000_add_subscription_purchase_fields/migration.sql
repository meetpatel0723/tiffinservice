-- AlterTable
ALTER TABLE "Subscription" ADD COLUMN     "addressSnapshot" JSONB,
ADD COLUMN     "idempotencyKey" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "Subscription_idempotencyKey_key" ON "Subscription"("idempotencyKey");
