-- Отпечатки фото для распознавания товара в браузере.

-- AlterTable
ALTER TABLE "product_photos" ADD COLUMN     "embedding" BYTEA,
ADD COLUMN     "embeddingModel" TEXT;

