-- Долги покупателей: часть чека «в долг» и погашения частями.

-- AlterEnum
ALTER TYPE "PaymentMethod" ADD VALUE 'DEBT';

-- AlterTable
ALTER TABLE "returns" ADD COLUMN     "debtWrittenOff" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "debts" (
    "id" UUID NOT NULL,
    "saleId" UUID NOT NULL,
    "customerName" TEXT NOT NULL,
    "customerPhone" TEXT NOT NULL,
    "searchText" TEXT NOT NULL,
    "note" TEXT,
    "dueDate" DATE,
    "amount" INTEGER NOT NULL,
    "paid" INTEGER NOT NULL DEFAULT 0,
    "writtenOff" INTEGER NOT NULL DEFAULT 0,
    "cashierId" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "debts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "debt_payments" (
    "id" UUID NOT NULL,
    "debtId" UUID NOT NULL,
    "shiftId" UUID NOT NULL,
    "cashierId" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" INTEGER NOT NULL,
    "channelId" UUID,
    "channelName" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "debt_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "debts_saleId_key" ON "debts"("saleId");

-- CreateIndex
CREATE INDEX "debts_closedAt_createdAt_idx" ON "debts"("closedAt", "createdAt");

-- CreateIndex
CREATE INDEX "debts_searchText_idx" ON "debts"("searchText");

-- CreateIndex
CREATE INDEX "debt_payments_debtId_createdAt_idx" ON "debt_payments"("debtId", "createdAt");

-- CreateIndex
CREATE INDEX "debt_payments_shiftId_idx" ON "debt_payments"("shiftId");

-- CreateIndex
CREATE INDEX "debt_payments_createdAt_idx" ON "debt_payments"("createdAt");

-- AddForeignKey
ALTER TABLE "debts" ADD CONSTRAINT "debts_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debts" ADD CONSTRAINT "debts_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_debtId_fkey" FOREIGN KEY ("debtId") REFERENCES "debts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_channelId_fkey" FOREIGN KEY ("channelId") REFERENCES "payment_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Погашено и списано возвратом вместе не больше самого долга: переплату
-- и двойное погашение отсекает сама база, даже при гонке двух касс.
ALTER TABLE "debts" ADD CONSTRAINT "debts_amounts_check"
    CHECK ("amount" > 0 AND "paid" >= 0 AND "writtenOff" >= 0 AND "paid" + "writtenOff" <= "amount");

ALTER TABLE "debt_payments" ADD CONSTRAINT "debt_payments_amount_check"
    CHECK ("amount" > 0 AND "method"::text <> 'DEBT');
