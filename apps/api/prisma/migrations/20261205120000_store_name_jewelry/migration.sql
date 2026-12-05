-- Магазин называется «jewelry.tj»: новое значение по умолчанию и название в
-- чеке там, где ещё стоит прежнее имя. Своё название, заданное владельцем, не
-- трогается.

-- AlterTable
ALTER TABLE "settings" ALTER COLUMN "storeName" SET DEFAULT 'jewelry.tj';

-- Прежнее название
UPDATE "settings" SET "storeName" = 'jewelry.tj' WHERE "storeName" = '24';
