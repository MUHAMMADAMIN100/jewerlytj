-- Магазин называется «24»: новое значение по умолчанию и название в чеке
-- там, где ещё стоит прежнее имя. Своё название, заданное владельцем, не
-- трогается.

-- AlterTable
ALTER TABLE "settings" ALTER COLUMN "storeName" SET DEFAULT '24';

-- Прежнее название
UPDATE "settings" SET "storeName" = '24' WHERE "storeName" = 'Chrono';
