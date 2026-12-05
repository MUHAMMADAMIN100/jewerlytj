-- Удаление чека владельцем: чек остаётся в истории с отметкой, кто и когда
-- его удалил; товар возвращается на склад движением CANCEL.

-- AlterEnum
ALTER TYPE "StockMovementKind" ADD VALUE 'CANCEL';

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "canceledAt" TIMESTAMP(3),
ADD COLUMN     "canceledById" UUID,
ADD COLUMN     "canceledByName" TEXT;
