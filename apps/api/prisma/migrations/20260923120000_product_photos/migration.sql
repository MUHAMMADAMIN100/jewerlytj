-- Фото товаров: для кассира и для распознавания по снимку.

-- CreateTable
CREATE TABLE "product_photos" (
    "id" UUID NOT NULL,
    "productId" UUID NOT NULL,
    "data" BYTEA NOT NULL,
    "thumb" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "product_photos_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "product_photos_productId_createdAt_idx" ON "product_photos"("productId", "createdAt");

-- AddForeignKey
ALTER TABLE "product_photos" ADD CONSTRAINT "product_photos_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

