/**
 * Полная очистка истории продаж — перед началом настоящей работы магазина,
 * когда в базе остались пробные чеки.
 *
 * Удаляет все чеки с позициями и оплатами, возвраты, долги по этим чекам и
 * их погашения, проданные заказы с сайта и закрытые смены. Открытые смены
 * остаются (пустыми). Товары, остатки, движения склада, приход, расходы,
 * сотрудники и настройки не трогает. Нумерация чеков, возвратов и смен
 * продолжается с первого свободного номера: после полной очистки — с № 1.
 *
 * Чеки из интерфейса так не убрать: «Удалить» у владельца лишь помечает чек
 * удалённым и оставляет его в истории.
 *
 * Запуск — из каталога, где виден @prisma/client, с DATABASE_URL в окружении:
 *
 *   node scripts/clear-sales-history.mjs                       что лежит в базе
 *   node scripts/clear-sales-history.mjs backup > копия.txt     копия удаляемого
 *   node scripts/clear-sales-history.mjs clear --confirm=30     очистка
 *   node scripts/clear-sales-history.mjs restore --file=копия.txt   вернуть
 *
 * Без команды ничего не меняет. У «clear» число в --confirm должно совпасть
 * с числом чеков в базе: так очистка не уйдёт не в ту базу и не сотрёт то,
 * что появилось после проверки. Сначала всегда снимается копия.
 */

import { readFileSync } from 'node:fs';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const [command = 'overview', ...flags] = process.argv.slice(2);
const flag = (name) => flags.find((item) => item.startsWith(`--${name}=`))?.split('=').slice(1).join('=');

const BEGIN = '###SALES-HISTORY-BACKUP-BEGIN###';
const END = '###SALES-HISTORY-BACKUP-END###';

/**
 * Что уходит в копию и удаляется, в порядке восстановления: строка не может
 * появиться раньше той, на которую ссылается. where — условие отбора строк.
 */
const TABLES = [
  // Закрытые смены; с расходом «из кассы» смена остаётся — иначе расход
  // потерял бы ссылку на свой ящик.
  {
    name: 'shifts',
    where: `"closedAt" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM expenses e WHERE e."shiftId" = t.id)`,
  },
  { name: 'orders', where: `status = 'SOLD'` },
  { name: 'order_items', where: `"orderId" IN (SELECT id FROM orders WHERE status = 'SOLD')` },
  { name: 'sales', where: 'TRUE' },
  { name: 'sale_items', where: 'TRUE' },
  { name: 'payments', where: 'TRUE' },
  { name: 'returns', where: 'TRUE' },
  { name: 'return_items', where: 'TRUE' },
  { name: 'debts', where: 'TRUE' },
  { name: 'debt_payments', where: 'TRUE' },
];

/** Счётчики номеров: после очистки — первый свободный номер. */
const SEQUENCES = ['sales', 'returns', 'shifts'];

/** То, что очистка не должна задеть: сверяется до и после. */
const UNTOUCHED = `
  SELECT
    (SELECT count(*) FROM products)::int AS products,
    (SELECT coalesce(sum(stock), 0) FROM products)::int AS stock,
    (SELECT count(*) FROM stock_movements)::int AS movements,
    (SELECT count(*) FROM purchases)::int AS purchases,
    (SELECT count(*) FROM expenses)::int AS expenses,
    (SELECT count(*) FROM users)::int AS users,
    (SELECT count(*) FROM categories)::int AS categories,
    (SELECT count(*) FROM sms_messages)::int AS sms,
    (SELECT count(*) FROM orders WHERE status <> 'SOLD')::int AS open_orders,
    (SELECT count(*) FROM shifts WHERE "closedAt" IS NULL)::int AS open_shifts,
    (SELECT coalesce(string_agg(number::text, ',' ORDER BY number), '') FROM shifts
      WHERE "closedAt" IS NULL) AS open_shift_numbers`;

const one = async (client, sql) => (await client.$queryRawUnsafe(sql))[0];

async function counts(client) {
  const result = {};
  for (const table of TABLES) {
    const row = await one(client, `SELECT count(*)::int AS n FROM "${table.name}" t WHERE ${table.where}`);
    result[table.name] = row.n;
  }
  return result;
}

async function overview() {
  const selected = await counts(prisma);
  const untouched = await one(prisma, UNTOUCHED);
  const kept = await one(
    prisma,
    `SELECT count(*)::int AS n FROM shifts t WHERE "closedAt" IS NOT NULL
       AND EXISTS (SELECT 1 FROM expenses e WHERE e."shiftId" = t.id)`,
  );
  console.log('Будет удалено:');
  console.log(`  чеки ${selected.sales} (позиций ${selected.sale_items}, оплат ${selected.payments})`);
  console.log(`  возвраты ${selected.returns} (позиций ${selected.return_items})`);
  console.log(`  долги ${selected.debts}, погашения ${selected.debt_payments}`);
  console.log(`  проданные заказы с сайта ${selected.orders} (позиций ${selected.order_items})`);
  console.log(`  закрытые смены ${selected.shifts}`);
  console.log('Останется как есть:');
  console.log(`  открытые смены: ${untouched.open_shifts} (№ ${untouched.open_shift_numbers || '—'})`);
  if (kept.n > 0) console.log(`  закрытые смены с расходами из кассы: ${kept.n}`);
  console.log(`  товары ${untouched.products}, на складе ${untouched.stock} шт., движений ${untouched.movements}`);
  console.log(`  приходы ${untouched.purchases}, расходы ${untouched.expenses}, сотрудники ${untouched.users}`);
  console.log(`  смс ${untouched.sms}, заказы не проданные ${untouched.open_orders}`);
  return selected;
}

async function backup() {
  const data = { takenAt: new Date().toISOString(), tables: {}, smsLinks: [], sequences: {} };
  // Одним снимком: между чтением таблиц не должен вклиниться новый чек.
  await prisma.$transaction(
    async (tx) => {
      for (const table of TABLES) {
        const row = await one(
          tx,
          `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) AS rows
             FROM (SELECT * FROM "${table.name}" t WHERE ${table.where}) t`,
        );
        data.tables[table.name] = row.rows;
      }
      // Смены, которые очистка не удаляет (открытые и с расходами из кассы),
      // но на которые ссылаются чеки, возвраты и погашения: если такую смену
      // позже закроют и уберут следующей очисткой, копия вернёт и её.
      const referenced = await one(
        tx,
        `SELECT coalesce(json_agg(row_to_json(t)), '[]'::json) AS rows FROM (
           SELECT * FROM "shifts" t WHERE NOT (${TABLES[0].where}) AND (
             EXISTS (SELECT 1 FROM "sales" s WHERE s."shiftId" = t.id)
             OR EXISTS (SELECT 1 FROM "returns" r WHERE r."shiftId" = t.id)
             OR EXISTS (SELECT 1 FROM "debt_payments" p WHERE p."shiftId" = t.id))
         ) t`,
      );
      data.referencedShifts = referenced.rows;
      // Смс при удалении чека остаётся, но теряет ссылку на него.
      data.smsLinks = await tx.$queryRawUnsafe(
        `SELECT id, "saleId" FROM sms_messages WHERE "saleId" IS NOT NULL`,
      );
      for (const table of SEQUENCES) {
        const row = await one(
          tx,
          `SELECT last_value::int AS last, is_called FROM ${table}_number_seq`,
        );
        data.sequences[table] = { last: row.last, isCalled: row.is_called };
      }
    },
    { isolationLevel: 'RepeatableRead', timeout: 60_000 },
  );
  const summary = Object.entries(data.tables).map(([name, rows]) => `${name} ${rows.length}`);
  console.error(
    `Копия: ${summary.join(', ')}; оставшихся смен с чеками ${data.referencedShifts.length}; ` +
      `ссылок смс ${data.smsLinks.length}`,
  );
  // В base64 и между метками: вывод удалённой консоли может добавить своё.
  console.log(`${BEGIN}${Buffer.from(JSON.stringify(data)).toString('base64')}${END}`);
}

async function resetSequences(client) {
  for (const table of SEQUENCES) {
    await client.$queryRawUnsafe(
      `SELECT setval('${table}_number_seq', coalesce((SELECT max(number) FROM "${table}"), 0) + 1, false)`,
    );
  }
}

async function clear() {
  const expected = Number(flag('confirm'));
  const before = await counts(prisma);
  if (!Number.isInteger(expected) || expected !== before.sales) {
    throw new Error(
      `В базе чеков: ${before.sales}. Очистка запускается только с --confirm=${before.sales} — ` +
        'после проверки, что это та база, и после снятия копии.',
    );
  }

  await prisma.$transaction(
    async (tx) => {
      // Тот же счёт, но уже внутри снимка, с которым работает удаление: чек,
      // пробитый после проверки, в копию не попал — стирать его нельзя.
      const now = await one(tx, 'SELECT count(*)::int AS n FROM "sales"');
      if (now.n !== expected) {
        throw new Error(`Чеков стало ${now.n}, а копия снималась с ${expected}: снимите копию заново`);
      }
      const untouchedBefore = await one(tx, UNTOUCHED);

      // Порядок — от зависимых строк к тем, на которые они ссылаются.
      await tx.$executeRawUnsafe('DELETE FROM "debt_payments"');
      await tx.$executeRawUnsafe('DELETE FROM "debts"');
      await tx.$executeRawUnsafe('DELETE FROM "returns"'); // позиции возвратов — каскадом
      await tx.$executeRawUnsafe('DELETE FROM "sales"'); // позиции и оплаты — каскадом
      await tx.$executeRawUnsafe(`DELETE FROM "orders" WHERE status = 'SOLD'`); // позиции — каскадом
      await tx.$executeRawUnsafe(
        `DELETE FROM "shifts" t WHERE ${TABLES.find((table) => table.name === 'shifts').where}`,
      );

      // Не сошлось хоть что-то — откатывается всё.
      const after = await counts(tx);
      const left = Object.entries(after).filter(([, n]) => n !== 0);
      if (left.length > 0) {
        throw new Error(`Удалилось не всё: ${left.map(([name, n]) => `${name} ${n}`).join(', ')}`);
      }
      const untouchedAfter = await one(tx, UNTOUCHED);
      for (const key of Object.keys(untouchedBefore)) {
        if (untouchedBefore[key] !== untouchedAfter[key]) {
          throw new Error(`Задето лишнее: ${key} было ${untouchedBefore[key]}, стало ${untouchedAfter[key]}`);
        }
      }
    },
    { isolationLevel: 'Serializable', timeout: 120_000 },
  );

  // Счётчики — после фиксации: их сдвиг не откатывается, а считается он от
  // того, что осталось в таблицах, поэтому безопасен при любом исходе.
  await resetSequences(prisma);
  console.log(
    `Удалено: чеки ${before.sales}, возвраты ${before.returns}, долги ${before.debts}, ` +
      `погашения ${before.debt_payments}, проданные заказы ${before.orders}, смены ${before.shifts}`,
  );
}

async function restore() {
  const file = flag('file');
  if (!file) throw new Error('Укажите файл копии: restore --file=путь');
  const text = readFileSync(file, 'utf8');
  const start = text.indexOf(BEGIN);
  const end = text.indexOf(END);
  if (start === -1 || end === -1) throw new Error('В файле нет копии истории продаж');
  const data = JSON.parse(Buffer.from(text.slice(start + BEGIN.length, end), 'base64').toString('utf8'));

  await prisma.$transaction(
    async (tx) => {
      // Копия возвращается только в очищенную базу: поверх живых чеков она
      // столкнулась бы с ними номерами.
      const present = await one(tx, 'SELECT (SELECT count(*) FROM sales)::int AS sales');
      if (present.sales > 0) {
        throw new Error(`В базе уже есть чеки (${present.sales}): копия возвращается только в пустую историю`);
      }
      // Смена, которую очистка оставила, обычно на месте — тогда она не
      // трогается; возвращается только та, которой уже нет.
      const kept = data.referencedShifts ?? [];
      if (kept.length > 0) {
        const returned = await tx.$executeRawUnsafe(
          `INSERT INTO "shifts" SELECT * FROM json_populate_recordset(null::"shifts", $1::json)
             ON CONFLICT DO NOTHING`,
          JSON.stringify(kept),
        );
        if (returned > 0) console.log(`Возвращены смены, которых уже не было: ${returned}`);
      }
      for (const table of TABLES) {
        const rows = data.tables[table.name] ?? [];
        if (rows.length === 0) continue;
        await tx.$executeRawUnsafe(
          `INSERT INTO "${table.name}" SELECT * FROM json_populate_recordset(null::"${table.name}", $1::json)`,
          JSON.stringify(rows),
        );
      }
      for (const link of data.smsLinks) {
        await tx.$executeRawUnsafe(
          `UPDATE sms_messages SET "saleId" = $1::uuid WHERE id = $2::uuid`,
          link.saleId,
          link.id,
        );
      }
    },
    { isolationLevel: 'Serializable', timeout: 120_000 },
  );
  for (const [table, state] of Object.entries(data.sequences)) {
    await prisma.$queryRawUnsafe(
      `SELECT setval('${table}_number_seq', GREATEST($1::bigint, coalesce((SELECT max(number) FROM "${table}"), 0)), $2::boolean)`,
      state.last,
      state.isCalled,
    );
  }
  const summary = Object.entries(data.tables).map(([name, rows]) => `${name} ${rows.length}`);
  console.log(`Возвращено из копии от ${data.takenAt}: ${summary.join(', ')}`);
}

try {
  if (command === 'overview') await overview();
  else if (command === 'backup') await backup();
  else if (command === 'clear') await clear();
  else if (command === 'restore') await restore();
  else throw new Error(`Неизвестная команда «${command}»: overview, backup, clear или restore`);
} catch (error) {
  console.error(`Ошибка: ${error.message}`);
  process.exitCode = 1;
} finally {
  await prisma.$disconnect();
}
