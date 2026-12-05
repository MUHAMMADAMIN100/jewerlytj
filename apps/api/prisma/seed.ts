import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { buildProductSearchText, generateInternalBarcode } from '@chrono/shared';

const prisma = new PrismaClient();

/**
 * Демонстрационный каталог часового бутика.
 *
 * Только для разработки и тестов: в бою каталог заводит владелец. Цены и
 * заводской штрихкод нескольких позиций подобраны под сквозные проверки —
 * «Casio F-91W-1» стоит 220.00, ремешок и батарейка по 25.00, а у ремешка
 * заводской код, который нарисован в видео поддельной камеры.
 */
const CATALOG: Array<{
  category: string;
  categoryTj: string;
  items: Array<{
    nameRu: string;
    nameTj: string;
    price: number;
    cost: number;
    stock: number;
    minStock: number;
    /** Заводской штрихкод. Если не указан, система сгенерирует свой. */
    barcode?: string;
  }>;
}> = [
  {
    category: 'Casio',
    categoryTj: 'Casio',
    items: [
      { nameRu: 'Casio F-91W-1 классика', nameTj: 'Соати Casio F-91W-1 классикӣ', price: 22000, cost: 14000, stock: 7, minStock: 3 },
      { nameRu: 'Casio A158WA-1 ретро серебро', nameTj: 'Соати Casio A158WA-1 ретро нуқрагин', price: 38000, cost: 24000, stock: 12, minStock: 4 },
      { nameRu: 'Casio A168WG-9 золотые', nameTj: 'Соати Casio A168WG-9 тиллоранг', price: 52000, cost: 33000, stock: 9, minStock: 3 },
      { nameRu: 'Casio G-Shock GA-2100-1A1', nameTj: 'Соати Casio G-Shock GA-2100-1A1', price: 165000, cost: 118000, stock: 5, minStock: 2 },
      { nameRu: 'Casio G-Shock DW-5600E-1', nameTj: 'Соати Casio G-Shock DW-5600E-1', price: 98000, cost: 69000, stock: 8, minStock: 2 },
      { nameRu: 'Casio Edifice EFR-526D-1A', nameTj: 'Соати Casio Edifice EFR-526D-1A', price: 145000, cost: 102000, stock: 1, minStock: 2 },
    ],
  },
  {
    category: 'Tissot',
    categoryTj: 'Tissot',
    items: [
      { nameRu: 'Tissot PRX Powermatic 80', nameTj: 'Соати Tissot PRX Powermatic 80', price: 850000, cost: 640000, stock: 3, minStock: 1 },
      { nameRu: 'Tissot Le Locle Powermatic 80', nameTj: 'Соати Tissot Le Locle Powermatic 80', price: 720000, cost: 545000, stock: 2, minStock: 1 },
      { nameRu: 'Tissot Gentleman Quartz', nameTj: 'Соати Tissot Gentleman Quartz', price: 540000, cost: 405000, stock: 2, minStock: 2 },
      { nameRu: 'Tissot Everytime 40 мм', nameTj: 'Соати Tissot Everytime 40 мм', price: 330000, cost: 248000, stock: 4, minStock: 1 },
    ],
  },
  {
    category: 'Женские',
    categoryTj: 'Занона',
    items: [
      { nameRu: 'Casio LA680WGA-9 золотые женские', nameTj: 'Соати занонаи Casio LA680WGA-9 тиллоранг', price: 45000, cost: 28000, stock: 10, minStock: 3 },
      { nameRu: 'Casio Sheen SHE-4540', nameTj: 'Соати занонаи Casio Sheen SHE-4540', price: 120000, cost: 84000, stock: 4, minStock: 2 },
      { nameRu: 'Tissot Bellissima 29 мм', nameTj: 'Соати занонаи Tissot Bellissima 29 мм', price: 390000, cost: 292000, stock: 2, minStock: 1 },
    ],
  },
  {
    category: 'Премиум',
    categoryTj: 'Премиум',
    items: [
      { nameRu: 'Seiko Presage Cocktail Time', nameTj: 'Соати Seiko Presage Cocktail Time', price: 690000, cost: 520000, stock: 2, minStock: 1 },
      { nameRu: 'Citizen Eco-Drive BM7100', nameTj: 'Соати Citizen Eco-Drive BM7100', price: 310000, cost: 228000, stock: 3, minStock: 1 },
      { nameRu: 'Orient Bambino классика', nameTj: 'Соати Orient Bambino классикӣ', price: 260000, cost: 186000, stock: 0, minStock: 1 },
    ],
  },
  {
    category: 'Ремешки и браслеты',
    categoryTj: 'Тасмаҳо ва дастпонаҳо',
    items: [
      { nameRu: 'Ремешок силиконовый 20 мм чёрный', nameTj: 'Тасмаи силиконии 20 мм сиёҳ', price: 2500, cost: 1100, stock: 45, minStock: 10, barcode: '6941487210824' },
      { nameRu: 'Ремешок кожаный 20 мм коричневый', nameTj: 'Тасмаи чармии 20 мм қаҳваранг', price: 12000, cost: 6500, stock: 18, minStock: 5 },
      { nameRu: 'Браслет стальной 22 мм', nameTj: 'Дастпонаи пӯлодин 22 мм', price: 18000, cost: 10500, stock: 9, minStock: 3 },
      { nameRu: 'Ремешок NATO нейлон 20 мм', nameTj: 'Тасмаи NATO нейлонӣ 20 мм', price: 9000, cost: 4200, stock: 22, minStock: 5 },
    ],
  },
  {
    category: 'Батарейки и уход',
    categoryTj: 'Батареяҳо ва нигоҳубин',
    items: [
      { nameRu: 'Батарейка Renata 371', nameTj: 'Батареяи Renata 371', price: 2500, cost: 900, stock: 52, minStock: 10 },
      { nameRu: 'Батарейка Renata 377', nameTj: 'Батареяи Renata 377', price: 2500, cost: 900, stock: 4, minStock: 10 },
      { nameRu: 'Салфетка для часов микрофибра', nameTj: 'Дастмолча барои соат микрофибра', price: 1500, cost: 500, stock: 60, minStock: 15 },
      { nameRu: 'Шкатулка для часов на 6 штук', nameTj: 'Қуттии соат барои 6 дона', price: 35000, cost: 21000, stock: 5, minStock: 2 },
    ],
  },
];

async function main(): Promise<void> {
  console.log('Заполнение базы демонстрационными данными...');

  await prisma.settings.upsert({
    where: { id: 1 },
    create: {
      id: 1,
      storeName: 'jewelry.tj',
      storeAddress: 'Душанбе',
      storePhone: '+992 00 000 00 00',
      receiptFooter: 'Ташаккур барои харид! Спасибо за покупку!',
      cashierMaxDiscountBasisPoints: 1000,
      lowStockThreshold: 5,
    },
    update: {},
  });

  const owner = await prisma.user.upsert({
    where: { login: 'admin' },
    create: {
      login: 'admin',
      fullName: 'Владелец магазина',
      role: 'OWNER',
      passwordHash: await bcrypt.hash('admin12345', 10),
    },
    update: {},
  });

  await prisma.user.upsert({
    where: { login: 'kassir' },
    create: {
      login: 'kassir',
      fullName: 'Фарход Каримов',
      role: 'CASHIER',
      passwordHash: await bcrypt.hash('kassir12345', 10),
      // PIN задан заранее, чтобы быстрый вход можно было проверить сразу.
      pinHash: await bcrypt.hash('2468', 10),
    },
    update: {},
  });

  const existingProducts = await prisma.product.count();
  if (existingProducts > 0) {
    console.log(`В базе уже ${existingProducts} товаров, каталог не трогаю.`);
    return;
  }

  let created = 0;

  for (const group of CATALOG) {
    const category = await prisma.category.create({
      data: { nameRu: group.category, nameTj: group.categoryTj },
    });

    for (const item of group.items) {
      let barcode = item.barcode;
      let generated = false;

      if (!barcode) {
        const sequence = await prisma.barcodeSequence.create({ data: {} });
        barcode = generateInternalBarcode(sequence.id);
        generated = true;
      }

      const product = await prisma.product.create({
        data: {
          nameRu: item.nameRu,
          nameTj: item.nameTj,
          barcode,
          barcodeGenerated: generated,
          categoryId: category.id,
          price: item.price,
          averageCost: item.cost,
          stock: item.stock,
          minStock: item.minStock,
          searchText: buildProductSearchText({
            nameRu: item.nameRu,
            nameTj: item.nameTj,
            barcode,
          }),
        },
      });

      // Начальный остаток оформляется движением склада, как и в бою.
      await prisma.stockMovement.create({
        data: {
          productId: product.id,
          kind: 'ADJUSTMENT',
          quantityDelta: item.stock,
          unitCost: item.cost,
          reason: 'RECOUNT',
          note: 'Начальный остаток',
          stockAfter: item.stock,
          userId: owner.id,
        },
      });

      created += 1;
    }
  }

  console.log(`Готово: ${created} товаров в ${CATALOG.length} категориях.`);
  console.log('Владелец: admin / admin12345');
  console.log('Кассир:   kassir / kassir12345, PIN 2468');
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
