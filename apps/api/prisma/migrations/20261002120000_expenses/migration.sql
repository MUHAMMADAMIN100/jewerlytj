-- Расходы магазина: аренда, зарплата, доставка и прочее. Расход «из кассы»
-- ссылается на смену и уменьшает её «Должно быть в кассе»; удалённый остаётся
-- в таблице с отметкой, кто и когда удалил.

-- CreateTable
CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL,
    "code" TEXT,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 100,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "expenses" (
    "id" UUID NOT NULL,
    "number" SERIAL NOT NULL,
    "amount" INTEGER NOT NULL,
    "categoryId" UUID NOT NULL,
    "comment" TEXT,
    "spentOn" DATE NOT NULL,
    "shiftId" UUID,
    "createdById" UUID NOT NULL,
    "createdByName" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "deletedAt" TIMESTAMP(3),
    "deletedById" UUID,
    "deletedByName" TEXT,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_code_key" ON "expense_categories"("code");

-- CreateIndex
CREATE UNIQUE INDEX "expense_categories_name_key" ON "expense_categories"("name");

-- CreateIndex
CREATE UNIQUE INDEX "expenses_number_key" ON "expenses"("number");

-- CreateIndex
CREATE INDEX "expenses_deletedAt_spentOn_idx" ON "expenses"("deletedAt", "spentOn");

-- CreateIndex
CREATE INDEX "expenses_createdById_spentOn_idx" ON "expenses"("createdById", "spentOn");

-- CreateIndex
CREATE INDEX "expenses_shiftId_idx" ON "expenses"("shiftId");

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Готовые статьи. Названия переводятся на таджикский по коду; «Прочее» —
-- последним, свои статьи владельца встают перед ним.
INSERT INTO "expense_categories" ("id", "code", "name", "sortOrder") VALUES
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e1', 'RENT', 'Аренда', 10),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e2', 'SALARY', 'Зарплата', 20),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e3', 'UTILITIES', 'Коммунальные', 30),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e4', 'DELIVERY', 'Доставка', 40),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e5', 'ADS', 'Реклама', 50),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e6', 'HOUSEHOLD', 'Хозяйственные', 60),
    ('5e1f0a7c-2b3d-4e5f-9a6b-7c8d000000e7', 'OTHER', 'Прочее', 1000);
