-- Безналичные способы оплаты вместо жёстких «Карта» и «Перевод».

CREATE TABLE "payment_channels" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_channels_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "payment_channels_name_key" ON "payment_channels"("name");

-- Способы, с которых начинает магазин.
INSERT INTO "payment_channels" ("id", "name", "sortOrder") VALUES
    ('7b0c6d1e-0d1a-4c1e-9a1b-1d5c00000001', 'Карта DC', 1),
    ('7b0c6d1e-0d1a-4c1e-9a1b-1d5c00000002', 'Alif', 2);

-- Прежние «Карта» и «Перевод» становятся скрытыми способами — только если по
-- ним были продажи. Старые чеки сохраняют своё название, а на кассе этих
-- кнопок больше нет.
INSERT INTO "payment_channels" ("id", "name", "active", "sortOrder")
SELECT '7b0c6d1e-0d1a-4c1e-9a1b-1d5c000000c1', 'Карта', false, 100
WHERE EXISTS (SELECT 1 FROM "payments" WHERE "method" = 'CARD');

INSERT INTO "payment_channels" ("id", "name", "active", "sortOrder")
SELECT '7b0c6d1e-0d1a-4c1e-9a1b-1d5c000000c2', 'Перевод', false, 101
WHERE EXISTS (SELECT 1 FROM "payments" WHERE "method" = 'TRANSFER');

ALTER TABLE "payments" ADD COLUMN "channelId" UUID, ADD COLUMN "channelName" TEXT;

UPDATE "payments"
SET "channelId" = '7b0c6d1e-0d1a-4c1e-9a1b-1d5c000000c1', "channelName" = 'Карта'
WHERE "method" = 'CARD';

UPDATE "payments"
SET "channelId" = '7b0c6d1e-0d1a-4c1e-9a1b-1d5c000000c2', "channelName" = 'Перевод'
WHERE "method" = 'TRANSFER';

-- Перечисление способов: CARD и TRANSFER сливаются в CASHLESS.
DROP INDEX "payments_saleId_method_key";

ALTER TYPE "PaymentMethod" RENAME TO "PaymentMethod_old";
CREATE TYPE "PaymentMethod" AS ENUM ('CASH', 'CASHLESS');
ALTER TABLE "payments" ALTER COLUMN "method" TYPE "PaymentMethod"
    USING (CASE WHEN "method"::text = 'CASH' THEN 'CASH' ELSE 'CASHLESS' END)::"PaymentMethod";
DROP TYPE "PaymentMethod_old";

CREATE UNIQUE INDEX "payments_saleId_method_channelId_key" ON "payments"("saleId", "method", "channelId");
CREATE INDEX "payments_channelId_idx" ON "payments"("channelId");

ALTER TABLE "payments" ADD CONSTRAINT "payments_channelId_fkey"
    FOREIGN KEY ("channelId") REFERENCES "payment_channels"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
