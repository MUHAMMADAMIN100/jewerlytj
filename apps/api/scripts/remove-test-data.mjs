/**
 * Удаление тестовых данных — следов проверок на рабочей базе.
 *
 * Проверки на боевом сайте заводят сотрудников «ТЕСТ Кассир …», товары
 * «ТЕСТ …» и приходы на них. Из интерфейса их не убрать: сотрудника можно
 * только выключить, товар — отправить в архив, приход не удаляется вовсе.
 *
 * Удаляются:
 *   — сотрудники-кассиры с логином «test.…» и именем «ТЕСТ …»;
 *   — товары с названием «ТЕСТ …», их фото и движения склада;
 *   — приходы, целиком состоящие из удаляемых товаров;
 *   — по списку: архивные товары (--products=id,id) и опустевшие категории
 *     (--categories=id,id) — пробные записи, названные как попало.
 *
 * Ничего не удаляется, если хоть что-то мешает: у товара есть чек, возврат
 * или заказ, приход смешан с настоящими товарами, у сотрудника есть смены
 * или чеки. Сессии удаляемых сотрудников в копию не идут — после возврата
 * им пришлось бы войти заново.
 *
 * Запуск — из каталога, где виден @prisma/client, с DATABASE_URL в окружении:
 *
 *   node scripts/remove-test-data.mjs [--archived]              что будет удалено
 *   node scripts/remove-test-data.mjs backup > копия.txt         копия удаляемого
 *   node scripts/remove-test-data.mjs clear --confirm=<код>      удаление
 *   node scripts/remove-test-data.mjs restore --file=копия.txt   вернуть
 *
 * Без команды ничего не меняет и печатает код подтверждения — отпечаток
 * отобранного. «clear» сверяет его уже внутри своей транзакции: появилось
 * или изменилось что-то после проверки и копии — удаления не будет.
 * --archived добавляет к обзору архивные товары без «ТЕСТ» в названии — из
 * них выбирают список для --products. Списки передаются всем командам.
 */

import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const [first = 'overview', ...rest] = process.argv.slice(2);
const command = first.startsWith('--') ? 'overview' : first;
const flags = first.startsWith('--') ? [first, ...rest] : rest;
const flag = (name) => flags.find((item) => item.startsWith(`--${name}=`))?.split('=').slice(1).join('=');
const has = (name) => flags.includes(`--${name}`);

const BEGIN = '###TEST-DATA-BACKUP-BEGIN###';
const END = '###TEST-DATA-BACKUP-END###';

const TEST_USER = `login LIKE 'test.%' AND "fullName" LIKE 'ТЕСТ%' AND role = 'CASHIER'`;
const TEST_PRODUCT = `"nameRu" LIKE 'ТЕСТ%'`;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function idList(name) {
  const items = (flag(name) ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const bad = items.filter((item) => !UUID.test(item));
  if (bad.length > 0) throw new Error(`--${name}: не идентификатор — ${bad.join(', ')}`);
  return [...new Set(items.map((item) => item.toLowerCase()))];
}

const rows = (client, sql, ...params) => client.$queryRawUnsafe(sql, ...params);
const one = async (client, sql, ...params) => (await rows(client, sql, ...params))[0];
const ids = (list) => list.map((row) => row.id);
const day = (value) => new Date(value).toISOString().slice(0, 10);
const money = (value) => (value / 100).toFixed(2);

/**
 * Что отобрано к удалению и что этому мешает. Читается в том же снимке базы,
 * в котором работает вызвавшая команда.
 */
async function select(client) {
  const extraProducts = idList('products');
  const extraCategories = idList('categories');
  const problems = [];

  const users = await rows(
    client,
    `SELECT id, login, "fullName" FROM users WHERE ${TEST_USER} ORDER BY "createdAt", id`,
  );
  const products = await rows(
    client,
    `SELECT id, "nameRu", archived, stock, "createdAt", NOT (${TEST_PRODUCT}) AS listed
       FROM products WHERE ${TEST_PRODUCT} OR id = ANY($1::uuid[]) ORDER BY "createdAt", id`,
    extraProducts,
  );
  const productIds = ids(products);
  const purchases = await rows(
    client,
    `SELECT p.id, p.number, p.supplier, p.total, p."createdAt" FROM purchases p
      WHERE EXISTS (SELECT 1 FROM purchase_items i
                     WHERE i."purchaseId" = p.id AND i."productId" = ANY($1::uuid[]))
      ORDER BY p.number`,
    productIds,
  );
  const categories = await rows(
    client,
    `SELECT id, "nameRu" FROM categories WHERE id = ANY($1::uuid[]) ORDER BY "createdAt", id`,
    extraCategories,
  );
  const userIds = ids(users);
  const purchaseIds = ids(purchases);
  const categoryIds = ids(categories);

  // Товар по списку — только архивный и только существующий.
  for (const id of extraProducts) {
    const product = products.find((item) => item.id === id);
    if (!product) problems.push(`товара ${id} нет в базе`);
    else if (!product.archived) problems.push(`товар «${product.nameRu}» не в архиве`);
  }
  for (const id of extraCategories) {
    if (!categoryIds.includes(id)) problems.push(`категории ${id} нет в базе`);
  }

  const inUse = await rows(
    client,
    `SELECT p."nameRu",
        (SELECT count(*) FROM sale_items x WHERE x."productId" = p.id)::int AS sales,
        (SELECT count(*) FROM return_items x WHERE x."productId" = p.id)::int AS returns,
        (SELECT count(*) FROM order_items x WHERE x."productId" = p.id)::int AS orders
       FROM products p WHERE p.id = ANY($1::uuid[])`,
    productIds,
  );
  for (const product of inUse) {
    if (product.sales + product.returns + product.orders === 0) continue;
    problems.push(
      `у товара «${product.nameRu}» есть история: позиций чеков ${product.sales}, ` +
        `возвратов ${product.returns}, заказов ${product.orders}`,
    );
  }

  const mixed = await rows(
    client,
    `SELECT p.number FROM purchases p
      WHERE p.id = ANY($1::uuid[]) AND EXISTS (
        SELECT 1 FROM purchase_items i
         WHERE i."purchaseId" = p.id AND NOT i."productId" = ANY($2::uuid[]))`,
    purchaseIds,
    productIds,
  );
  for (const purchase of mixed) {
    problems.push(`в приходе № ${purchase.number} есть и товары, которые остаются`);
  }

  const busy = await rows(
    client,
    `SELECT u.login,
        (SELECT count(*) FROM shifts x WHERE x."cashierId" = u.id)::int AS shifts,
        (SELECT count(*) FROM sales x WHERE x."cashierId" = u.id)::int AS sales,
        (SELECT count(*) FROM returns x WHERE x."cashierId" = u.id)::int AS returns,
        (SELECT count(*) FROM debts x WHERE x."cashierId" = u.id)::int AS debts,
        (SELECT count(*) FROM debt_payments x WHERE x."cashierId" = u.id)::int AS repayments,
        (SELECT count(*) FROM purchases x
          WHERE x."userId" = u.id AND NOT x.id = ANY($2::uuid[]))::int AS purchases
       FROM users u WHERE u.id = ANY($1::uuid[])`,
    userIds,
    purchaseIds,
  );
  for (const user of busy) {
    const { login, ...links } = user;
    const held = Object.entries(links).filter(([, count]) => count > 0);
    if (held.length === 0) continue;
    const list = held.map(([name, count]) => `${name} ${count}`).join(', ');
    problems.push(`за сотрудником ${login} числятся: ${list}`);
  }

  const filled = await rows(
    client,
    `SELECT c."nameRu", count(p.id)::int AS products FROM categories c
       JOIN products p ON p."categoryId" = c.id AND NOT p.id = ANY($2::uuid[])
      WHERE c.id = ANY($1::uuid[]) GROUP BY c.id, c."nameRu"`,
    categoryIds,
    productIds,
  );
  for (const category of filled) {
    problems.push(`в категории «${category.nameRu}» остаются товары: ${category.products}`);
  }

  // Движения остающихся товаров, записанные удаляемым сотрудником: движение
  // остаётся, но теряет имя — копия его помнит.
  const orphaned = await rows(
    client,
    `SELECT id, "userId" FROM stock_movements
      WHERE "userId" = ANY($1::uuid[]) AND NOT "productId" = ANY($2::uuid[]) ORDER BY id`,
    userIds,
    productIds,
  );

  const sets = {
    users: userIds,
    products: productIds,
    purchases: purchaseIds,
    categories: categoryIds,
  };
  // Отпечаток: те же строки и в том же состоянии, что видели при проверке.
  const state = await one(
    client,
    `SELECT
        (SELECT coalesce(string_agg(id::text || ':' || stock || ':' || archived, ','
                  ORDER BY id), '')
           FROM products WHERE id = ANY($1::uuid[])) AS products,
        (SELECT coalesce(string_agg(id::text || ':' || total, ',' ORDER BY id), '')
           FROM purchases WHERE id = ANY($2::uuid[])) AS purchases,
        (SELECT count(*) FROM stock_movements
          WHERE "productId" = ANY($1::uuid[]))::int AS movements,
        (SELECT count(*) FROM product_photos
          WHERE "productId" = ANY($1::uuid[]))::int AS photos`,
    productIds,
    purchaseIds,
  );
  const digest = createHash('sha256')
    .update(JSON.stringify([sets, state, orphaned.map((row) => row.id)]))
    .digest('hex')
    .slice(0, 8);
  const sizes = [userIds, purchaseIds, productIds, categoryIds].map((list) => list.length);
  const code = `${sizes.join('-')}-${digest}`;

  return { users, products, purchases, categories, orphaned, sets, state, problems, code };
}

/** То, что удаление не должно задеть: сверяется до и после в одной транзакции. */
function untouched(client, sets) {
  return one(
    client,
    `SELECT
        (SELECT count(*) FROM products WHERE NOT id = ANY($1::uuid[]))::int AS products,
        (SELECT coalesce(sum(stock), 0) FROM products WHERE NOT id = ANY($1::uuid[]))::int AS stock,
        (SELECT md5(coalesce(string_agg(id::text || ':' || stock || ':' || archived || ':' ||
                  coalesce("categoryId"::text, '-'), ',' ORDER BY id), ''))
           FROM products WHERE NOT id = ANY($1::uuid[])) AS products_state,
        (SELECT count(*) FROM stock_movements
          WHERE NOT "productId" = ANY($1::uuid[]))::int AS movements,
        (SELECT count(*) FROM product_photos
          WHERE NOT "productId" = ANY($1::uuid[]))::int AS photos,
        (SELECT count(*) FROM purchases WHERE NOT id = ANY($2::uuid[]))::int AS purchases,
        (SELECT count(*) FROM purchase_items
          WHERE NOT "purchaseId" = ANY($2::uuid[]))::int AS purchase_items,
        (SELECT count(*) FROM users WHERE NOT id = ANY($3::uuid[]))::int AS users,
        (SELECT md5(coalesce(string_agg(login || ':' || role || ':' || active, ','
                  ORDER BY login), ''))
           FROM users WHERE NOT id = ANY($3::uuid[])) AS users_state,
        (SELECT count(*) FROM refresh_tokens
          WHERE NOT "userId" = ANY($3::uuid[]))::int AS sessions,
        (SELECT count(*) FROM categories WHERE NOT id = ANY($4::uuid[]))::int AS categories,
        (SELECT count(*) FROM shifts)::int AS shifts,
        (SELECT coalesce(string_agg(number::text, ',' ORDER BY number), '') FROM shifts
          WHERE "closedAt" IS NULL) AS open_shifts,
        (SELECT count(*) FROM sales)::int AS sales,
        (SELECT count(*) FROM orders)::int AS orders,
        (SELECT count(*) FROM expenses)::int AS expenses,
        (SELECT count(*) FROM sms_messages)::int AS sms,
        (SELECT count(*) FROM payment_channels)::int AS channels,
        (SELECT md5(row_to_json(s)::text) FROM settings s LIMIT 1) AS settings`,
    sets.products,
    sets.purchases,
    sets.users,
    sets.categories,
  );
}

function refuse(problems) {
  throw new Error(`удалению мешает:\n  — ${problems.join('\n  — ')}`);
}

async function overview() {
  await prisma.$transaction(
    async (tx) => {
      const plan = await select(tx);
      const kept = await untouched(tx, plan.sets);

      console.log(`Будут удалены сотрудники (${plan.users.length}):`);
      for (const user of plan.users) console.log(`  ${user.login} — ${user.fullName}`);
      console.log(`Приходы (${plan.purchases.length}):`);
      for (const purchase of plan.purchases) {
        const supplier = purchase.supplier ?? 'без поставщика';
        console.log(
          `  № ${purchase.number} от ${day(purchase.createdAt)} — ${supplier}, ` +
            `${money(purchase.total)}`,
        );
      }
      console.log(
        `Товары (${plan.products.length}), с ними движений склада ${plan.state.movements}, ` +
          `фото ${plan.state.photos}:`,
      );
      for (const product of plan.products) {
        const place = product.archived ? 'архив' : 'В СПИСКЕ';
        console.log(
          `  ${day(product.createdAt)} ${place} остаток ${product.stock} — ` +
            `${product.nameRu}${product.listed ? ' (по списку)' : ''}`,
        );
      }
      console.log(`Категории (${plan.categories.length}):`);
      for (const category of plan.categories) console.log(`  ${category.nameRu}`);
      if (plan.orphaned.length > 0) {
        console.log(
          `Движений остающихся товаров, которые потеряют имя сотрудника: ${plan.orphaned.length}`,
        );
      }

      console.log('Останется как есть:');
      console.log(
        `  товары ${kept.products}, на складе ${kept.stock} шт., ` +
          `движений ${kept.movements}, фото ${kept.photos}`,
      );
      console.log(
        `  приходы ${kept.purchases}, сотрудники ${kept.users}, категории ${kept.categories}`,
      );
      console.log(
        `  смены ${kept.shifts} (открытые: № ${kept.open_shifts || '—'}), чеки ${kept.sales}`,
      );
      console.log(`  заказы ${kept.orders}, расходы ${kept.expenses}, смс ${kept.sms}`);

      if (has('archived')) {
        const archived = await rows(
          tx,
          `SELECT p.id, p."nameRu", p.stock, p."createdAt",
              c."nameRu" AS category, c.id AS "categoryId",
              (SELECT count(*) FROM product_photos x WHERE x."productId" = p.id)::int AS photos
             FROM products p LEFT JOIN categories c ON c.id = p."categoryId"
            WHERE p.archived AND NOT (p.${TEST_PRODUCT}) ORDER BY p."createdAt", p.id`,
        );
        console.log(`В архиве без «ТЕСТ» в названии (${archived.length}) — для --products:`);
        for (const product of archived) {
          const category = product.category
            ? ` | категория «${product.category}» ${product.categoryId}`
            : '';
          console.log(
            `  ${product.id} | ${day(product.createdAt)} | остаток ${product.stock} | ` +
              `фото ${product.photos} | ${product.nameRu}${category}`,
          );
        }
      }

      if (plan.problems.length > 0) {
        console.log(`Удалению мешает:\n  — ${plan.problems.join('\n  — ')}`);
      } else {
        console.log(`Код подтверждения: ${plan.code}`);
      }
    },
    { isolationLevel: 'RepeatableRead', timeout: 60_000 },
  );
}

/** Таблицы копии в порядке возврата: строка не раньше той, на которую ссылается. */
const BACKUP = [
  ['users', 'id', 'users'],
  ['categories', 'id', 'categories'],
  ['products', 'id', 'products'],
  ['product_photos', '"productId"', 'products'],
  ['purchases', 'id', 'purchases'],
  ['purchase_items', '"purchaseId"', 'purchases'],
  ['stock_movements', '"productId"', 'products'],
];

async function backup() {
  const data = { takenAt: new Date().toISOString(), tables: {}, sequences: {} };
  // Одним снимком: между чтением таблиц ничего не должно вклиниться.
  await prisma.$transaction(
    async (tx) => {
      const plan = await select(tx);
      if (plan.problems.length > 0) refuse(plan.problems);
      data.code = plan.code;
      data.sets = plan.sets;
      data.movementUsers = plan.orphaned;
      for (const [table, column, set] of BACKUP) {
        const row = await one(
          tx,
          `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) AS rows
             FROM (SELECT * FROM "${table}" WHERE ${column} = ANY($1::uuid[])) t`,
          plan.sets[set],
        );
        data.tables[table] = row.rows;
      }
      const sequence = await one(
        tx,
        'SELECT last_value::int AS last, is_called FROM purchases_number_seq',
      );
      data.sequences.purchases = { last: sequence.last, isCalled: sequence.is_called };
    },
    { isolationLevel: 'RepeatableRead', timeout: 120_000 },
  );
  const summary = Object.entries(data.tables).map(([name, list]) => `${name} ${list.length}`);
  console.error(`Копия (код ${data.code}): ${summary.join(', ')}`);
  // В base64 и между метками: вывод удалённой консоли может добавить своё.
  console.log(`${BEGIN}${Buffer.from(JSON.stringify(data)).toString('base64')}${END}`);
}

async function clear() {
  const expected = flag('confirm');
  let report = '';

  await prisma.$transaction(
    async (tx) => {
      const plan = await select(tx);
      if (plan.problems.length > 0) refuse(plan.problems);
      // Отпечаток считается внутри снимка, с которым работает удаление: то,
      // что появилось после проверки и копии, в копию не попало.
      if (expected !== plan.code) {
        throw new Error(
          `отобрано ${plan.code}. Удаление запускается только с --confirm=${plan.code} — после ` +
            'проверки, что это та база и те строки, и после снятия копии.',
        );
      }
      const before = await untouched(tx, plan.sets);

      // Порядок — от зависимых строк к тем, на которые они ссылаются. Каскадом
      // за приходом уходят его позиции, за товаром — движения склада и фото,
      // за сотрудником — сессии.
      for (const table of ['purchases', 'products', 'users', 'categories']) {
        await tx.$executeRawUnsafe(
          `DELETE FROM "${table}" WHERE id = ANY($1::uuid[])`,
          plan.sets[table],
        );
      }

      // Не сошлось хоть что-то — откатывается всё.
      const left = await one(
        tx,
        `SELECT
            (SELECT count(*) FROM users WHERE id = ANY($1::uuid[]))::int AS users,
            (SELECT count(*) FROM products WHERE id = ANY($2::uuid[]))::int AS products,
            (SELECT count(*) FROM purchases WHERE id = ANY($3::uuid[]))::int AS purchases,
            (SELECT count(*) FROM categories WHERE id = ANY($4::uuid[]))::int AS categories,
            (SELECT count(*) FROM stock_movements
              WHERE "productId" = ANY($2::uuid[]))::int AS movements,
            (SELECT count(*) FROM product_photos
              WHERE "productId" = ANY($2::uuid[]))::int AS photos,
            (SELECT count(*) FROM purchase_items
              WHERE "purchaseId" = ANY($3::uuid[]))::int AS purchase_items,
            (SELECT count(*) FROM refresh_tokens
              WHERE "userId" = ANY($1::uuid[]))::int AS sessions`,
        plan.sets.users,
        plan.sets.products,
        plan.sets.purchases,
        plan.sets.categories,
      );
      const remains = Object.entries(left).filter(([, count]) => count !== 0);
      if (remains.length > 0) {
        const list = remains.map(([name, count]) => `${name} ${count}`).join(', ');
        throw new Error(`удалилось не всё: ${list}`);
      }
      const after = await untouched(tx, plan.sets);
      for (const key of Object.keys(before)) {
        if (before[key] !== after[key]) {
          throw new Error(`задето лишнее: ${key} было ${before[key]}, стало ${after[key]}`);
        }
      }
      report =
        `Удалено: сотрудники ${plan.users.length}, приходы ${plan.purchases.length}, ` +
        `товары ${plan.products.length} (движений ${plan.state.movements}, ` +
        `фото ${plan.state.photos}), категории ${plan.categories.length}`;
    },
    { isolationLevel: 'Serializable', timeout: 120_000 },
  );

  // Счётчик — после фиксации: его сдвиг не откатывается, а считается он от
  // того, что осталось в таблице, поэтому безопасен при любом исходе.
  await rows(
    prisma,
    `SELECT setval('purchases_number_seq',
       coalesce((SELECT max(number) FROM purchases), 0) + 1, false)`,
  );
  console.log(report);
}

async function restore() {
  const file = flag('file');
  if (!file) throw new Error('укажите файл копии: restore --file=путь');
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start === -1 || end === -1) throw new Error('в файле нет копии тестовых данных');
  const packed = text.slice(start + BEGIN.length, end);
  const data = JSON.parse(Buffer.from(packed, 'base64').toString('utf8'));

  await prisma.$transaction(
    async (tx) => {
      // Копия возвращается только туда, где её строк нет: поверх живых она
      // столкнулась бы с ними логинами, штрихкодами и номерами приходов.
      const taken = await one(
        tx,
        `SELECT
            (SELECT count(*) FROM users
              WHERE id = ANY($1::uuid[]) OR login = ANY($2::text[]))::int AS users,
            (SELECT count(*) FROM products
              WHERE id = ANY($3::uuid[]) OR barcode = ANY($4::text[]))::int AS products,
            (SELECT count(*) FROM purchases
              WHERE id = ANY($5::uuid[]) OR number = ANY($6::int[]))::int AS purchases,
            (SELECT count(*) FROM categories WHERE id = ANY($7::uuid[]))::int AS categories`,
        data.sets.users,
        data.tables.users.map((row) => row.login),
        data.sets.products,
        data.tables.products.map((row) => row.barcode),
        data.sets.purchases,
        data.tables.purchases.map((row) => row.number),
        data.sets.categories,
      );
      const clash = Object.entries(taken).filter(([, count]) => count !== 0);
      if (clash.length > 0) {
        const list = clash.map(([name, count]) => `${name} ${count}`).join(', ');
        throw new Error(`в базе уже есть строки копии: ${list}`);
      }
      for (const [table] of BACKUP) {
        const list = data.tables[table] ?? [];
        if (list.length === 0) continue;
        await tx.$executeRawUnsafe(
          `INSERT INTO "${table}"
             SELECT * FROM json_populate_recordset(null::"${table}", $1::json)`,
          JSON.stringify(list),
        );
      }
      for (const link of data.movementUsers ?? []) {
        await tx.$executeRawUnsafe(
          'UPDATE stock_movements SET "userId" = $1::uuid WHERE id = $2::uuid',
          link.userId,
          link.id,
        );
      }
    },
    { isolationLevel: 'Serializable', timeout: 120_000 },
  );
  const state = data.sequences.purchases;
  await rows(
    prisma,
    `SELECT setval('purchases_number_seq',
       GREATEST($1::bigint, coalesce((SELECT max(number) FROM purchases), 0)), $2::boolean)`,
    state.last,
    state.isCalled,
  );
  const summary = Object.entries(data.tables).map(([name, list]) => `${name} ${list.length}`);
  console.log(`Возвращено из копии от ${data.takenAt}: ${summary.join(', ')}`);
}

try {
  if (command === 'overview') await overview();
  else if (command === 'backup') await backup();
  else if (command === 'clear') await clear();
  else if (command === 'restore') await restore();
  else throw new Error(`неизвестная команда «${command}»: overview, backup, clear или restore`);
} catch (error) {
  console.error(`Ошибка: ${error.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
