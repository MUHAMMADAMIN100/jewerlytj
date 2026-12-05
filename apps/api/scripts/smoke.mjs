/**
 * Сквозная проверка API: полный рабочий день магазина.
 *
 * Запускается против живого сервера и рабочей базы:
 *   node scripts/smoke.mjs [http://localhost:3010]
 *
 * Проверки идут по-русски и по-таджикски намеренно — кодировка на стыке
 * Windows, Node и PostgreSQL ломалась в прошлых проектах, и поймать это можно
 * только реальными строками.
 */

import { MOCK_SENDER, startPayomMock } from './payom-mock.mjs';

const BASE = (process.argv[2] ?? 'http://localhost:3010').replace(/\/$/, '');

let passed = 0;
let failed = 0;
const failures = [];

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok   ${name}`);
  } else {
    failed += 1;
    failures.push(`${name}${details ? ` — ${details}` : ''}`);
    console.log(`  FAIL ${name}${details ? ` — ${details}` : ''}`);
  }
}

function section(title) {
  console.log(`\n${title}`);
}

let throttleWaited = false;

async function api(path, options = {}) {
  const result = await request(path, options);

  // Проверка входов упирается в защиту от перебора паролей, если гонять её
  // несколько раз подряд. Один раз пережидаем окно и продолжаем.
  if (result.status === 429 && !throttleWaited) {
    throttleWaited = true;
    console.log('  ··   сработало ограничение частоты, жду 61 секунду');
    await new Promise((resolve) => setTimeout(resolve, 61_000));
    return request(path, options);
  }

  if (options.expectStatus !== undefined && result.status !== options.expectStatus) {
    throw new Error(
      `${options.method ?? 'GET'} ${path}: ожидался статус ${options.expectStatus}, получен ${
        result.status
      }: ${JSON.stringify(result.data).slice(0, 300)}`,
    );
  }

  return result;
}

async function request(path, { method = 'GET', body, token } = {}) {
  const response = await fetch(`${BASE}/api${path}`, {
    method,
    headers: {
      ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const text = await response.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
  }

  return { status: response.status, data };
}

const uuid = () => crypto.randomUUID();
const money = (diram) => (diram / 100).toFixed(2);

async function main() {
  console.log(`Проверка API: ${BASE}\n`);

  section('Здоровье сервиса');
  const health = await api('/health', { expectStatus: 200 });
  check('health отвечает ok', health.data?.status === 'ok');

  section('Авторизация');
  const ownerLogin = await api('/auth/login', {
    method: 'POST',
    body: { login: 'admin', password: 'admin12345' },
    expectStatus: 200,
  });
  const owner = ownerLogin.data.accessToken;
  check('владелец вошёл', Boolean(owner));
  check('роль владельца верна', ownerLogin.data.user.role === 'OWNER');

  const badLogin = await api('/auth/login', {
    method: 'POST',
    body: { login: 'admin', password: 'неверный-пароль' },
  });
  check('неверный пароль отклонён', badLogin.status === 401);

  const cashierLogin = await api('/auth/login', {
    method: 'POST',
    body: { login: 'kassir', password: 'kassir12345' },
    expectStatus: 200,
  });
  const cashier = cashierLogin.data.accessToken;
  const cashierId = cashierLogin.data.user.id;
  check('кассир вошёл', Boolean(cashier));

  const pinLogin = await api('/auth/pin', {
    method: 'POST',
    body: { userId: cashierId, pin: '2468' },
    expectStatus: 200,
  });
  check('вход по PIN работает', Boolean(pinLogin.data.accessToken));

  const wrongPin = await api('/auth/pin', {
    method: 'POST',
    body: { userId: cashierId, pin: '1111' },
  });
  check('неверный PIN отклонён', wrongPin.status === 401);

  // Тот же PIN, что в наполнении: остальные проверки входят по нему.
  const setOwnPin = await api('/auth/pin/set', {
    token: cashier,
    method: 'POST',
    body: { pin: '2468' },
  });
  check('кассир задаёт себе PIN', setOwnPin.status === 204,
    `${setOwnPin.status} ${JSON.stringify(setOwnPin.data)}`);

  const noToken = await api('/products');
  check('без токена доступа нет', noToken.status === 401);

  section('Кодировка и каталог');
  const products = await api('/products?limit=500', { token: owner, expectStatus: 200 });
  check('каталог не пуст', products.data.length > 0, `получено ${products.data.length}`);

  /**
   * Товар из наполнения базы — поиском, а не в первых 500 строках каталога:
   * за месяцы проверок в базе их стало больше, и товары на «Б» в первые 500
   * по алфавиту уже не попадали.
   */
  const seeded = async (name) => {
    const found = await api(`/products?search=${encodeURIComponent(name)}&limit=50`, {
      token: owner,
      expectStatus: 200,
    });
    return found.data.find((item) => item.nameRu.startsWith(name));
  };

  const cyrillic = await seeded('Ремешок силиконовый');
  check('русские названия целы', Boolean(cyrillic), cyrillic?.nameRu);
  const tajik = cyrillic?.nameTj.includes('Тасмаи') ? cyrillic : undefined;
  check('таджикские названия целы', Boolean(tajik), tajik?.nameTj);

  const search = await api('/products?search=' + encodeURIComponent('ремешок'), {
    token: owner,
    expectStatus: 200,
  });
  check('поиск по-русски находит товар', search.data.length > 0, `найдено ${search.data.length}`);

  section('Права доступа');
  const cashierProducts = await api('/products?limit=5', { token: cashier, expectStatus: 200 });
  check(
    'кассир не видит закупочную цену',
    cashierProducts.data.every((item) => item.averageCost === undefined),
  );
  check(
    'владелец видит закупочную цену',
    products.data.every((item) => typeof item.averageCost === 'number'),
  );

  const cashierReports = await api('/reports/summary?from=2026-01-01&to=2026-12-31', {
    token: cashier,
  });
  check('кассира не пускают в отчёты', cashierReports.status === 403);

  // Кассир заводит товар — из прихода, когда пришла модель, которой нет в
  // базе. Остаток и закупочную цену ему даёт приход, поэтому сервер ставит
  // их в ноль, что бы ни пришло в запросе.
  const cashierCreate = await api('/products', {
    token: cashier,
    method: 'POST',
    body: { nameRu: 'ТЕСТ модель от кассира', price: 150000, stock: 5, averageCost: 70000 },
  });
  check('кассир заводит товар', cashierCreate.status === 201, String(cashierCreate.status));
  const cashierProduct = cashierCreate.data;
  check('у товара кассира остаток ноль', cashierProduct?.stock === 0,
    String(cashierProduct?.stock));
  check('в ответе кассиру нет закупочной цены', !('averageCost' in (cashierProduct ?? {})));
  const cashierProductSeen = await api(`/products/${cashierProduct.id}`, {
    token: owner,
    expectStatus: 200,
  });
  check(
    'закупочная цена товара кассира — ноль',
    cashierProductSeen.data.averageCost === 0,
    String(cashierProductSeen.data.averageCost),
  );
  const cashierEditsProduct = await api(`/products/${cashierProduct.id}`, {
    token: cashier,
    method: 'PATCH',
    body: { price: 100 },
  });
  check('кассир не правит товар', cashierEditsProduct.status === 403);

  section('Штрихкоды');
  const generated = await api('/products', {
    token: owner,
    method: 'POST',
    body: {
      nameRu: 'Ремешок без штрихкода — тест',
      nameTj: 'Тасма бе штрихкод — тест',
      price: 5000,
      averageCost: 2000,
      stock: 10,
      minStock: 2,
    },
    expectStatus: 201,
  });
  const generatedProduct = generated.data;
  check('штрихкод сгенерирован', generatedProduct.barcode?.length === 13, generatedProduct.barcode);
  check('префикс внутреннего кода 200', generatedProduct.barcode?.startsWith('200'));
  check('помечен как сгенерированный', generatedProduct.barcodeGenerated === true);

  const byBarcode = await api(`/products/barcode/${generatedProduct.barcode}`, {
    token: cashier,
    expectStatus: 200,
  });
  check('товар находится по штрихкоду', byBarcode.data.id === generatedProduct.id);

  const missing = await api('/products/barcode/0000000000000', { token: cashier });
  check('неизвестный штрихкод даёт 404', missing.status === 404);

  section('Смена');

  // База между прогонами не сбрасывается: смена, оставшаяся с прошлого раза,
  // ломает проверку «без открытой смены продажа запрещена».
  for (const token of [cashier, owner]) {
    const open = await api('/shifts/current', { token });
    if (open.data) {
      await api('/shifts/close', {
        token,
        method: 'POST',
        body: { countedCash: Math.max(0, open.data.expectedCash ?? 0), note: 'Закрыта перед проверкой' },
      });
    }
  }

  const noShiftSale = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: generatedProduct.id, quantity: 1, unitPrice: 5000, discount: 0 }],
      orderDiscount: 0,
      payments: [{ method: 'CASH', amount: 5000 }],
    },
  });
  check('без открытой смены продажа запрещена', noShiftSale.status === 400);

  const shift = await api('/shifts/open', {
    token: cashier,
    method: 'POST',
    body: { openingCash: 50000 },
    expectStatus: 201,
  });
  check('смена открыта', Boolean(shift.data.id));
  check('остаток на начало записан', shift.data.openingCash === 50000);

  const doubleShift = await api('/shifts/open', {
    token: cashier,
    method: 'POST',
    body: { openingCash: 10000 },
  });
  check('вторая смена не открывается', doubleShift.status === 400);

  section('Продажа');
  const caseItem = await seeded('Casio A158WA-1 ретро серебро');
  const glassItem = await seeded('Батарейка Renata 371');
  const stockBefore = { case: caseItem.stock, glass: glassItem.stock };

  const saleId = uuid();
  const saleBody = {
    id: saleId,
    items: [
      { productId: caseItem.id, quantity: 2, unitPrice: caseItem.price, discount: 0 },
      { productId: glassItem.id, quantity: 1, unitPrice: glassItem.price, discount: 0 },
    ],
    orderDiscount: 0,
    payments: [],
  };
  const expectedTotal = caseItem.price * 2 + glassItem.price;
  saleBody.payments = [{ method: 'CASH', amount: expectedTotal }];
  saleBody.cashReceived = expectedTotal + 10000;

  const sale = await api('/sales', { token: cashier, method: 'POST', body: saleBody, expectStatus: 201 });
  check('чек создан', Boolean(sale.data.id));
  check('итог посчитан верно', sale.data.total === expectedTotal, `${money(sale.data.total)} vs ${money(expectedTotal)}`);
  check('сдача посчитана верно', sale.data.changeGiven === 10000, money(sale.data.changeGiven));
  check('кассир не видит прибыль в чеке', sale.data.profit === undefined);
  check(
    'кассир не видит себестоимость позиций',
    sale.data.items.every((item) => item.unitCost === undefined),
  );

  const repeated = await api('/sales', { token: cashier, method: 'POST', body: saleBody, expectStatus: 201 });
  check('повторная отправка не создаёт дубль', repeated.data.number === sale.data.number);

  const caseAfter = await api(`/products/${caseItem.id}`, { token: owner, expectStatus: 200 });
  check(
    'остаток списан один раз',
    caseAfter.data.stock === stockBefore.case - 2,
    `было ${stockBefore.case}, стало ${caseAfter.data.stock}`,
  );

  section('Проверки при оплате');
  const wrongPayment = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: glassItem.id, quantity: 1, unitPrice: glassItem.price, discount: 0 }],
      orderDiscount: 0,
      payments: [{ method: 'CASH', amount: glassItem.price - 100 }],
    },
  });
  check('недоплата отклонена', wrongPayment.status === 400);

  const staleprice = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: glassItem.id, quantity: 1, unitPrice: glassItem.price + 500, discount: 0 }],
      orderDiscount: 0,
      payments: [{ method: 'CASH', amount: glassItem.price + 500 }],
    },
  });
  check('устаревшая цена отклонена', staleprice.status === 400);

  const bigDiscount = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: glassItem.id, quantity: 1, unitPrice: glassItem.price, discount: 0 }],
      orderDiscount: Math.round(glassItem.price * 0.5),
      payments: [{ method: 'CASH', amount: glassItem.price - Math.round(glassItem.price * 0.5) }],
    },
  });
  check('скидка сверх лимита кассира отклонена', bigDiscount.status === 403);

  section('Смешанная оплата и скидка');
  // Смена принадлежит конкретному кассиру, поэтому владельцу нужна своя:
  // выручка каждого считается отдельно при пересчёте денег в ящике.
  const ownerShift = await api('/shifts/open', {
    token: owner,
    method: 'POST',
    body: { openingCash: 0 },
    expectStatus: 201,
  });
  check('владелец открыл свою смену', Boolean(ownerShift.data.id));

  section('Способы безнала');
  const channels = await api('/payment-channels', { token: cashier, expectStatus: 200 });
  const dc = channels.data.find((channel) => channel.name === 'Карта DC');
  const alif = channels.data.find((channel) => channel.name === 'Alif');
  check('кассир видит «Карта DC» и «Alif»', Boolean(dc?.active && alif?.active));

  const cashierCreates = await api('/payment-channels', {
    token: cashier,
    method: 'POST',
    body: { name: 'Кассирский банк' },
  });
  check('кассир не может добавить способ', cashierCreates.status === 403);

  const duplicate = await api('/payment-channels', {
    token: owner,
    method: 'POST',
    body: { name: 'alif' },
  });
  check('повтор названия без учёта регистра отклонён', duplicate.status === 409);

  const tempName = `Проверка ${Date.now().toString().slice(-6)}`;
  const created = await api('/payment-channels', {
    token: owner,
    method: 'POST',
    body: { name: tempName },
    expectStatus: 201,
  });
  const temp = created.data.find((channel) => channel.name === tempName);
  check('владелец добавил способ', Boolean(temp?.active));

  await api(`/payment-channels/${temp.id}`, {
    token: owner,
    method: 'PATCH',
    body: { active: false },
    expectStatus: 200,
  });
  const onHidden = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: caseItem.id, quantity: 1, unitPrice: caseItem.price, discount: 0 }],
      payments: [{ method: 'CASHLESS', channelId: temp.id, amount: caseItem.price }],
    },
  });
  check('продажа на скрытый способ отклонена', onHidden.status === 409, String(onHidden.status));

  const removed = await api(`/payment-channels/${temp.id}`, {
    token: owner,
    method: 'DELETE',
    expectStatus: 200,
  });
  check('неиспользованный способ удалён', !removed.data.some((channel) => channel.id === temp.id));

  const noChannel = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: caseItem.id, quantity: 1, unitPrice: caseItem.price, discount: 0 }],
      payments: [{ method: 'CASHLESS', amount: caseItem.price }],
    },
  });
  check('безнал без выбора банка отклонён', noChannel.status === 400, String(noChannel.status));

  const mixedTotalBefore = caseItem.price + glassItem.price;
  const mixedDiscount = 500;
  const mixedTotal = mixedTotalBefore - mixedDiscount;
  const mixedSale = await api('/sales', {
    token: owner,
    method: 'POST',
    body: {
      id: uuid(),
      items: [
        { productId: caseItem.id, quantity: 1, unitPrice: caseItem.price, discount: 0 },
        { productId: glassItem.id, quantity: 1, unitPrice: glassItem.price, discount: 0 },
      ],
      orderDiscount: mixedDiscount,
      payments: [
        { method: 'CASH', amount: 3000 },
        { method: 'CASHLESS', channelId: dc.id, amount: mixedTotal - 3000 },
      ],
    },
  });
  check('владелец продаёт со смешанной оплатой', mixedSale.status === 201, JSON.stringify(mixedSale.data).slice(0, 200));
  if (mixedSale.status === 201) {
    check('итог со скидкой верен', mixedSale.data.total === mixedTotal);
    check('скидка разложена по позициям',
      mixedSale.data.items.reduce((sum, item) => sum + item.total, 0) === mixedTotal);
    check('владелец видит прибыль', typeof mixedSale.data.profit === 'number');
    check(
      'в чеке записан способ «Карта DC»',
      mixedSale.data.payments.some(
        (payment) => payment.method === 'CASHLESS' && payment.channelName === 'Карта DC',
      ),
    );

    const ownerShiftNow = await api('/shifts/current', { token: owner, expectStatus: 200 });
    const dcRow = ownerShiftNow.data.cashlessByChannel.find((row) => row.channelId === dc.id);
    const alifRow = ownerShiftNow.data.cashlessByChannel.find((row) => row.channelId === alif.id);
    check('в смене безнал на «Карта DC»', dcRow?.amount === mixedTotal - 3000, money(dcRow?.amount ?? 0));
    check('в смене «Alif» показан с нулём', alifRow?.amount === 0);
    check('итог безнала сходится', ownerShiftNow.data.cashlessTotal === mixedTotal - 3000);

    const usedDelete = await api(`/payment-channels/${dc.id}`, { token: owner, method: 'DELETE' });
    check('способ с продажами удалить нельзя', usedDelete.status === 409);
  }

  section('Кассир видит только своё');
  const foreignSales = await api(`/sales?shiftId=${ownerShift.data.id}`, {
    token: cashier,
    expectStatus: 200,
  });
  check('чужие чеки не открываются через смену', foreignSales.data.length === 0,
    `получено ${foreignSales.data.length}`);
  const foreignShift = await api(`/shifts/${ownerShift.data.id}`, { token: cashier });
  check('чужая смена не открывается', foreignShift.status === 404, String(foreignShift.status));
  const ownerSeesShift = await api(`/shifts/${ownerShift.data.id}`, { token: owner });
  check('владелец открывает любую смену', ownerSeesShift.status === 200);

  section('Возврат');
  const saleForReturn = await api(`/sales/${saleId}`, { token: cashier, expectStatus: 200 });
  const returnLine = saleForReturn.data.items.find((item) => item.productId === caseItem.id);
  // Остаток берётся прямо перед возвратом: между продажей и возвратом тот же
  // товар успел уйти в другом чеке.
  const stockBeforeReturn = (await api(`/products/${caseItem.id}`, { token: owner })).data.stock;

  const partialReturn = await api('/returns', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      saleId,
      items: [{ saleItemId: returnLine.id, quantity: 1 }],
      reason: 'Не подошёл размер',
    },
    expectStatus: 201,
  });
  check('частичный возврат оформлен', partialReturn.data.total === returnLine.unitPrice, money(partialReturn.data.total));

  const stockAfterReturn = await api(`/products/${caseItem.id}`, { token: owner, expectStatus: 200 });
  check(
    'товар вернулся на склад',
    stockAfterReturn.data.stock === stockBeforeReturn + 1,
    `было ${stockBeforeReturn}, стало ${stockAfterReturn.data.stock}`,
  );

  const tooMuch = await api('/returns', {
    token: cashier,
    method: 'POST',
    body: { id: uuid(), saleId, items: [{ saleItemId: returnLine.id, quantity: 5 }] },
  });
  check('возврат сверх проданного запрещён', tooMuch.status === 400);

  // Осталась одна единица: две строки по одной вместе превышают остаток.
  const splitTooMuch = await api('/returns', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      saleId,
      items: [
        { saleItemId: returnLine.id, quantity: 1 },
        { saleItemId: returnLine.id, quantity: 1 },
      ],
    },
  });
  check('одна позиция двумя строками не обходит лимит', splitTooMuch.status === 400,
    String(splitTooMuch.status));

  section('Приход товара');
  const beforePurchase = await api(`/products/${generatedProduct.id}`, { token: owner, expectStatus: 200 });
  const purchase = await api('/purchases', {
    token: owner,
    method: 'POST',
    body: {
      supplier: 'ООО «Аксессуары Душанбе»',
      note: 'Поставка от 19 сентября',
      items: [{ productId: generatedProduct.id, quantity: 10, unitCost: 3000 }],
    },
    expectStatus: 201,
  });
  check('накладная создана', purchase.data.total === 30000, money(purchase.data.total));

  const afterPurchase = await api(`/products/${generatedProduct.id}`, { token: owner, expectStatus: 200 });
  check(
    'остаток увеличился',
    afterPurchase.data.stock === beforePurchase.data.stock + 10,
    `${beforePurchase.data.stock} → ${afterPurchase.data.stock}`,
  );
  // 10 шт по 2000 и 10 шт по 3000 дают среднюю 2500.
  check(
    'средняя себестоимость пересчитана',
    afterPurchase.data.averageCost === 2500,
    String(afterPurchase.data.averageCost),
  );

  // Кассир вносит приход с ценой из накладной — на свой новый товар, чтобы
  // не сдвинуть себестоимость товара, на которую опираются проверки ниже.
  const cashierNoCost = await api('/purchases', {
    token: cashier,
    method: 'POST',
    body: { items: [{ productId: cashierProduct.id, quantity: 3, unitCost: 0 }] },
  });
  check('приход кассира без цены отклонён', cashierNoCost.status === 400,
    `${cashierNoCost.status} ${JSON.stringify(cashierNoCost.data?.message ?? '')}`);

  const cashierPurchase = await api('/purchases', {
    token: cashier,
    method: 'POST',
    body: {
      supplier: 'ТЕСТ поставщик кассира',
      items: [{ productId: cashierProduct.id, quantity: 3, unitCost: 70000 }],
    },
    expectStatus: 201,
  });
  check('кассир провёл приход', cashierPurchase.data.total === 210000,
    money(cashierPurchase.data.total));
  check(
    'в приходе записано, кто внёс',
    cashierPurchase.data.userName === cashierLogin.data.user.fullName,
    cashierPurchase.data.userName,
  );
  const afterCashierPurchase = await api(`/products/${cashierProduct.id}`, {
    token: owner,
    expectStatus: 200,
  });
  check('приход кассира пополнил склад', afterCashierPurchase.data.stock === 3,
    String(afterCashierPurchase.data.stock));
  check('закупочная цена — из накладной кассира', afterCashierPurchase.data.averageCost === 70000,
    String(afterCashierPurchase.data.averageCost));

  const purchasesForCashier = await api('/purchases?page=1&pageSize=50', {
    token: cashier,
    expectStatus: 200,
  });
  const ownersSeen = purchasesForCashier.data.items.find((item) => item.id === purchase.data.id);
  check(
    'кассир видит и приход владельца — с ценами и суммой',
    ownersSeen?.total === 30000 && ownersSeen.items[0]?.unitCost === 3000,
    JSON.stringify(ownersSeen?.total),
  );
  check('владелец видит приход кассира', (
    await api('/purchases?page=1&pageSize=50', { token: owner, expectStatus: 200 })
  ).data.items.some((item) => item.id === cashierPurchase.data.id));
  // Товар кассира больше не нужен — в архив, чтобы не путался в каталоге.
  await api(`/products/${cashierProduct.id}`, {
    token: owner,
    method: 'DELETE',
    expectStatus: 204,
  });

  section('Категории от кассира');
  {
    const name = `ТЕСТ бренд ${Date.now()}`;
    const created = await api('/categories', {
      token: cashier,
      method: 'POST',
      body: { nameRu: name },
    });
    check('кассир создаёт категорию', created.status === 201, String(created.status));
    const again = await api('/categories', {
      token: owner,
      method: 'POST',
      body: { nameRu: `  ${name.toLocaleUpperCase('ru')} ` },
      expectStatus: 201,
    });
    check('такая же категория второй раз не заводится', again.data.id === created.data.id,
      `${again.data.nameRu}`);
    const all = (await api('/categories', { token: owner, expectStatus: 200 })).data;
    const key = name.toLocaleLowerCase('ru');
    check(
      'в списке она одна',
      all.filter((category) => category.nameRu.toLocaleLowerCase('ru') === key).length === 1,
    );
    const rename = await api(`/categories/${created.data.id}`, {
      token: cashier,
      method: 'PATCH',
      body: { nameRu: 'ТЕСТ чужое имя' },
    });
    check('кассир не переименует категорию', rename.status === 403);
    const remove = await api(`/categories/${created.data.id}`, {
      token: cashier,
      method: 'DELETE',
    });
    check('кассир не удалит категорию', remove.status === 403);
    await api(`/categories/${created.data.id}`, {
      token: owner,
      method: 'DELETE',
      expectStatus: 204,
    });
  }

  section('Корректировка остатка');
  const adjusted = await api('/products/adjust-stock', {
    token: owner,
    method: 'POST',
    body: { productId: generatedProduct.id, newStock: 5, reason: 'DAMAGE', note: 'Повреждено при перевозке' },
    expectStatus: 201,
  });
  check('остаток скорректирован', adjusted.data.stock === 5);

  const movements = await api(`/products/${generatedProduct.id}/movements`, {
    token: owner,
    expectStatus: 200,
  });
  check('история движения ведётся', movements.data.length >= 3, `записей: ${movements.data.length}`);
  check(
    'причина корректировки сохранена',
    movements.data[0]?.reason === 'Повреждено при перевозке',
    movements.data[0]?.reason,
  );

  section('Отчёты');
  const today = new Date(Date.now() + 5 * 3600 * 1000).toISOString().slice(0, 10);
  const summary = await api(`/reports/summary?from=${today}&to=${today}`, {
    token: owner,
    expectStatus: 200,
  });
  check('выручка за день посчитана', summary.data.revenue > 0, money(summary.data.revenue));
  check('продажи учтены', summary.data.salesCount >= 2, String(summary.data.salesCount));
  check('возвраты учтены', summary.data.returnsCount >= 1, String(summary.data.returnsCount));
  check('прибыль посчитана', typeof summary.data.profit === 'number', money(summary.data.profit));
  check(
    // Оборот — это наличные, безнал и то, что отдали в долг.
    'наличные, безнал и долг сходятся с оборотом',
    summary.data.payments.cash + summary.data.payments.cashless + summary.data.payments.debt ===
      summary.data.revenue + summary.data.returnsTotal,
    `${money(summary.data.payments.cash)} + ${money(summary.data.payments.cashless)} + ${money(summary.data.payments.debt)}`,
  );

  const top = await api(`/reports/top-products?from=${today}&to=${today}`, {
    token: owner,
    expectStatus: 200,
  });
  check('топ товаров построен', top.data.length > 0, `позиций: ${top.data.length}`);

  const daily = await api(`/reports/daily?from=${today}&to=${today}`, { token: owner, expectStatus: 200 });
  check('разбивка по дням работает', daily.data.length >= 1);

  section('Ответы и фильтры');
  const invalid = await api('/categories', { token: owner, method: 'POST', body: {} });
  check('ошибка валидации содержит statusCode', invalid.data?.statusCode === 400,
    JSON.stringify(invalid.data));
  check('текст ошибки по-русски', /[а-яё]/i.test(invalid.data?.message ?? ''), invalid.data?.message);

  const shortName = await api('/users', {
    token: owner,
    method: 'POST',
    body: { login: `t${Date.now()}`, fullName: 'Я', password: 'пароль-123', role: 'CASHIER' },
  });
  check('короткое имя отклонено по-русски', shortName.data?.message === 'Укажите имя',
    shortName.data?.message);

  const suffix = Date.now().toString().slice(-6);
  const archivedProduct = await api('/products', {
    token: owner,
    method: 'POST',
    body: { nameRu: `Архивный товар ${suffix}`, price: 100 },
    expectStatus: 201,
  });
  await api(`/products/${archivedProduct.data.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
  const searchArchived = (flag) =>
    api(`/products?includeArchived=${flag}&search=${encodeURIComponent(`архивный товар ${suffix}`)}`, {
      token: owner,
      expectStatus: 200,
    });
  check('includeArchived=false прячет архив', (await searchArchived('false')).data.length === 0);
  check('includeArchived=true показывает архив', (await searchArchived('true')).data.length === 1);

  const lowOnly = await api('/products?lowStockOnly=true', { token: owner, expectStatus: 200 });
  check(
    'заканчивающиеся — только с заданным минимумом',
    lowOnly.data.every((item) => item.minStock > 0 && item.stock <= item.minStock),
  );

  const cyrChannel = await api('/payment-channels', {
    token: owner,
    method: 'POST',
    body: { name: `Эсхата ${suffix}` },
    expectStatus: 201,
  });
  const cyrDuplicate = await api('/payment-channels', {
    token: owner,
    method: 'POST',
    body: { name: `эсхата ${suffix}` },
  });
  check('кириллица без учёта регистра — тот же способ', cyrDuplicate.status === 409,
    String(cyrDuplicate.status));
  const cyrCreated = cyrChannel.data.find((channel) => channel.name === `Эсхата ${suffix}`);
  if (cyrCreated) {
    await api(`/payment-channels/${cyrCreated.id}`, { token: owner, method: 'DELETE' });
  }

  const blockedLogin = `blocked${suffix}`;
  const blocked = await api('/users', {
    token: owner,
    method: 'POST',
    body: { login: blockedLogin, fullName: 'Уволенный кассир', password: 'пароль-123', role: 'CASHIER' },
    expectStatus: 201,
  });
  await api(`/users/${blocked.data.id}`, {
    token: owner,
    method: 'PATCH',
    body: { active: false },
    expectStatus: 200,
  });
  const blockedTry = await api('/auth/login', {
    method: 'POST',
    body: { login: blockedLogin, password: 'пароль-123' },
  });
  check(
    'отключённый получает «Неверный логин или пароль»',
    blockedTry.status === 401 && blockedTry.data?.message === 'Неверный логин или пароль',
    `${blockedTry.status} ${blockedTry.data?.message}`,
  );

  section('Долги клиентов');
  const shiftBeforeDebt = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  const debtPrice = glassItem.price;
  const debtTotal = debtPrice * 2;
  const prepaid = Math.floor(debtTotal / 4);
  const customer = { name: 'Фарход Каримов', phone: '+992 90 123-45-67', note: 'Сосед, вернёт в пятницу' };
  const debtSaleBody = {
    id: uuid(),
    items: [{ productId: glassItem.id, quantity: 2, unitPrice: debtPrice, discount: 0 }],
    orderDiscount: 0,
    payments: [
      { method: 'CASH', amount: prepaid },
      { method: 'DEBT', amount: debtTotal - prepaid },
    ],
    customer,
  };

  const noCustomer = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: { ...debtSaleBody, id: uuid(), customer: undefined },
  });
  check('долг без клиента не проводится', noCustomer.status === 400, noCustomer.data?.message);

  const customerWithoutDebt = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: { ...debtSaleBody, id: uuid(), payments: [{ method: 'CASH', amount: debtTotal }] },
  });
  check('клиент без долга не принимается', customerWithoutDebt.status === 400);

  const badPhone = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: { ...debtSaleBody, id: uuid(), customer: { name: 'Фарход', phone: '12' } },
  });
  check('короткий телефон отклонён', badPhone.status === 400 && /телефон/i.test(JSON.stringify(badPhone.data)));

  const pastDue = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: { ...debtSaleBody, id: uuid(), customer: { ...customer, dueDate: '2020-01-01' } },
  });
  check('срок в прошлом отклонён', pastDue.status === 400, pastDue.data?.message);

  const debtWithChannel = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      ...debtSaleBody,
      id: uuid(),
      payments: [{ method: 'DEBT', amount: debtTotal, channelId: alif.id }],
    },
  });
  check('у долга не бывает банка', debtWithChannel.status === 400);

  const debtSale = await api('/sales', { token: cashier, method: 'POST', body: debtSaleBody, expectStatus: 201 });
  check('продажа в долг проведена', Boolean(debtSale.data.debt?.id));
  check('в чеке долг последней строкой', debtSale.data.payments.at(-1)?.method === 'DEBT');
  check('в чеке имя клиента', debtSale.data.debt?.customerName === customer.name);
  const debtId = debtSale.data.debt.id;

  const debtSaleAgain = await api('/sales', { token: cashier, method: 'POST', body: debtSaleBody, expectStatus: 201 });
  check('повтор продажи в долг не создаёт второй долг', debtSaleAgain.data.debt?.id === debtId);

  const shiftAfterDebt = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  check(
    'в кассу легла только предоплата',
    shiftAfterDebt.data.expectedCash === shiftBeforeDebt.data.expectedCash + prepaid,
    `${money(shiftAfterDebt.data.expectedCash)} vs ${money(shiftBeforeDebt.data.expectedCash + prepaid)}`,
  );
  check(
    'смена знает, сколько отдано в долг',
    shiftAfterDebt.data.debtIssued === shiftBeforeDebt.data.debtIssued + debtTotal - prepaid,
  );

  const byName = await api(`/debts?search=${encodeURIComponent('фарход')}`, { token: cashier, expectStatus: 200 });
  check('долг ищется по имени без учёта регистра', byName.data.debts.some((debt) => debt.id === debtId));
  const byPhone = await api(`/debts?search=${encodeURIComponent('90 123 45')}`, { token: cashier, expectStatus: 200 });
  check('долг ищется по цифрам телефона', byPhone.data.debts.some((debt) => debt.id === debtId));
  const listed = byName.data.debts.find((debt) => debt.id === debtId);
  check('остаток долга верный', listed.remaining === debtTotal - prepaid, money(listed.remaining));
  check('предоплата видна', listed.prepaid === prepaid);
  check('долг открыт', listed.status === 'OPEN');
  check('сводка считает долг', byName.data.summary.outstanding >= debtTotal - prepaid);

  const detailsCashier = await api(`/debts/${debtId}`, { token: cashier, expectStatus: 200 });
  check('в долге товары чека', detailsCashier.data.items.length === 1 && detailsCashier.data.items[0].quantity === 2);
  check('кассир не видит себестоимость в долге', detailsCashier.data.items.every((item) => item.unitCost === undefined));
  check('в долге комментарий', detailsCashier.data.note === customer.note);
  const detailsOwner = await api(`/debts/${debtId}`, { token: owner, expectStatus: 200 });
  check('владелец видит себестоимость в долге', detailsOwner.data.items.every((item) => typeof item.unitCost === 'number'));

  const debtOverpay = await api(`/debts/${debtId}/payments`, {
    token: cashier,
    method: 'POST',
    body: { id: uuid(), amount: debtTotal, method: 'CASH' },
  });
  check('переплата отклонена', debtOverpay.status === 400 && /Остаток/.test(debtOverpay.data?.message ?? ''), debtOverpay.data?.message);

  const partBody = { id: uuid(), amount: 1000, method: 'CASH' };
  const part = await api(`/debts/${debtId}/payments`, { token: cashier, method: 'POST', body: partBody, expectStatus: 201 });
  check('частичное погашение принято', part.data.paid === 1000 && part.data.remaining === debtTotal - prepaid - 1000);
  const partAgain = await api(`/debts/${debtId}/payments`, { token: cashier, method: 'POST', body: partBody, expectStatus: 201 });
  check('повтор погашения не списывает дважды', partAgain.data.paid === 1000 && partAgain.data.payments.length === 1);

  const shiftAfterPart = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  check(
    'наличные погашения легли в кассу',
    shiftAfterPart.data.expectedCash === shiftAfterDebt.data.expectedCash + 1000,
  );

  const rest = part.data.remaining;
  const closedDebt = await api(`/debts/${debtId}/payments`, {
    token: cashier,
    method: 'POST',
    body: { id: uuid(), amount: rest, method: 'CASHLESS', channelId: alif.id },
    expectStatus: 201,
  });
  check('остаток погашен на Alif', closedDebt.data.remaining === 0 && closedDebt.data.status === 'PAID');
  check('история погашений из двух строк', closedDebt.data.payments.length === 2);
  check('в истории банк погашения', closedDebt.data.payments[1].channelName === 'Alif');

  const shiftAfterClose = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  const alifRepaid = shiftAfterClose.data.debtRepaidByChannel.find((row) => row.channelId === alif.id);
  check('погашение на Alif в смене', alifRepaid?.amount >= rest);
  check('безнал погашения не в кассе', shiftAfterClose.data.expectedCash === shiftAfterPart.data.expectedCash);

  const afterPaid = await api(`/debts/${debtId}/payments`, {
    token: cashier,
    method: 'POST',
    body: { id: uuid(), amount: 100, method: 'CASH' },
  });
  check('погашенный долг больше не принимает оплату', afterPaid.status === 400);

  const paidList = await api('/debts?status=paid', { token: cashier, expectStatus: 200 });
  check('погашенный долг в списке закрытых', paidList.data.debts.some((debt) => debt.id === debtId));
  const openList = await api('/debts?status=open', { token: cashier, expectStatus: 200 });
  check('и его нет среди открытых', !openList.data.debts.some((debt) => debt.id === debtId));

  // Возврат товара, взятого в долг: сначала гасится долг, наличными — только
  // принесённое. Весь чек в долг, 5.00 погашено, потом полный возврат.
  const returnDebtSale = await api('/sales', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      items: [{ productId: glassItem.id, quantity: 1, unitPrice: debtPrice, discount: 0 }],
      orderDiscount: 0,
      payments: [{ method: 'DEBT', amount: debtPrice }],
      customer: { name: 'Нилуфар', phone: '935551122', dueDate: new Date(Date.now() + 7 * 86_400_000 + 5 * 3_600_000).toISOString().slice(0, 10) },
    },
    expectStatus: 201,
  });
  const secondDebt = returnDebtSale.data.debt.id;
  check('весь чек можно взять в долг', returnDebtSale.data.payments.length === 1);
  await api(`/debts/${secondDebt}/payments`, {
    token: cashier,
    method: 'POST',
    body: { id: uuid(), amount: 500, method: 'CASH' },
    expectStatus: 201,
  });
  const beforeReturn = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  const debtReturn = await api('/returns', {
    token: cashier,
    method: 'POST',
    body: {
      id: uuid(),
      saleId: returnDebtSale.data.id,
      items: [{ saleItemId: returnDebtSale.data.items[0].id, quantity: 1 }],
    },
    expectStatus: 201,
  });
  check('возврат погасил остаток долга', debtReturn.data.debtWrittenOff === debtPrice - 500, money(debtReturn.data.debtWrittenOff));
  const afterReturn = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  check(
    'из кассы выдано только принесённое',
    afterReturn.data.expectedCash === beforeReturn.data.expectedCash - 500,
    `${money(afterReturn.data.expectedCash)} vs ${money(beforeReturn.data.expectedCash - 500)}`,
  );
  const returnedDebt = await api(`/debts/${secondDebt}`, { token: cashier, expectStatus: 200 });
  check('долг закрыт возвратом', returnedDebt.data.status === 'PAID' && returnedDebt.data.writtenOff === debtPrice - 500);

  const todayLocal = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
  const debtReport = await api(`/reports/summary?from=${todayLocal}&to=${todayLocal}`, { token: owner, expectStatus: 200 });
  check('в отчёте видно, сколько отдано в долг', debtReport.data.payments.debt >= debtTotal - prepaid + debtPrice);
  check('в отчёте видны погашения', debtReport.data.debtRepaid.count >= 3 && debtReport.data.debtRepaid.cash >= 1500);
  check('в отчёте текущий долг покупателей', typeof debtReport.data.debtOutstanding === 'number');

  const alifDelete = await api(`/payment-channels/${alif.id}`, { token: owner, method: 'DELETE' });
  check('банк с погашениями не удаляется', alifDelete.status === 409);

  section('Удаление чека');
  // Свой блок: имена здесь не пересекаются с разделами выше.
  {
    const cancelItem = glassItem;
    const todayForCancel = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
    const snapshot = async () => {
      const [shift, product, report, summary] = await Promise.all([
        api('/shifts/current', { token: cashier, expectStatus: 200 }),
        api(`/products/${cancelItem.id}`, { token: owner, expectStatus: 200 }),
        api(`/reports/summary?from=${todayForCancel}&to=${todayForCancel}`, { token: owner, expectStatus: 200 }),
        api(`/sales/summary?from=${todayForCancel}&to=${todayForCancel}`, { token: owner, expectStatus: 200 }),
      ]);
      return {
        expectedCash: shift.data.expectedCash,
        salesTotal: shift.data.salesTotal,
        salesCount: shift.data.salesCount,
        alif: shift.data.cashlessByChannel.find((row) => row.channelId === alif.id)?.amount ?? 0,
        stock: product.data.stock,
        revenue: report.data.revenue,
        reportCount: report.data.salesCount,
        historyTotal: summary.data.total,
        historyCount: summary.data.count,
      };
    };
    const sellForCancel = async (payments, extra = {}) =>
      api('/sales', {
        token: cashier,
        method: 'POST',
        body: {
          id: uuid(),
          items: [{ productId: cancelItem.id, quantity: 2, unitPrice: cancelItem.price, discount: 0 }],
          orderDiscount: 0,
          payments,
          ...extra,
        },
        expectStatus: 201,
      });

    // Наличные + безнал на Alif: после удаления всё возвращается как было.
    const cancelTotal = cancelItem.price * 2;
    const cashPart = Math.floor(cancelTotal / 2);
    const beforeCancelSale = await snapshot();
    const toCancel = await sellForCancel([
      { method: 'CASH', amount: cashPart },
      { method: 'CASHLESS', amount: cancelTotal - cashPart, channelId: alif.id },
    ]);
    check('чек для удаления можно удалить', toCancel.data.cancelBlock === null && toCancel.data.canceledAt === null);
    const afterCancelSale = await snapshot();

    const cashierCancel = await api(`/sales/${toCancel.data.id}/cancel`, { token: cashier, method: 'POST' });
    check('кассир удалить чек не может', cashierCancel.status === 403, `${cashierCancel.status}`);

    const canceled = await api(`/sales/${toCancel.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    check('владелец удалил чек', Boolean(canceled.data.canceledAt), canceled.data.canceledAt);
    check('видно, кто удалил', canceled.data.canceledByName === ownerLogin.data.user.fullName, canceled.data.canceledByName);
    const afterCancel = await snapshot();
    check('товар вернулся на склад', afterCancel.stock === afterCancelSale.stock + 2, `${afterCancelSale.stock} → ${afterCancel.stock}`);
    check('смена: оборот как до продажи', afterCancel.salesTotal === beforeCancelSale.salesTotal, `${money(afterCancel.salesTotal)} vs ${money(beforeCancelSale.salesTotal)}`);
    check('смена: чеков как до продажи', afterCancel.salesCount === beforeCancelSale.salesCount);
    check('смена: в кассе как до продажи', afterCancel.expectedCash === beforeCancelSale.expectedCash, `${money(afterCancel.expectedCash)} vs ${money(beforeCancelSale.expectedCash)}`);
    check('смена: Alif как до продажи', afterCancel.alif === beforeCancelSale.alif, `${money(afterCancel.alif)} vs ${money(beforeCancelSale.alif)}`);
    check('отчёт: выручка как до продажи', afterCancel.revenue === beforeCancelSale.revenue && afterCancel.reportCount === beforeCancelSale.reportCount);
    check('история: итог как до продажи', afterCancel.historyTotal === beforeCancelSale.historyTotal && afterCancel.historyCount === beforeCancelSale.historyCount);
    const canceledListed = await api(`/sales?search=${toCancel.data.number}`, { token: owner, expectStatus: 200 });
    check('удалённый чек остаётся в истории с отметкой', canceledListed.data[0]?.id === toCancel.data.id && Boolean(canceledListed.data[0]?.canceledAt));
    const cashierSees = await api(`/sales/${toCancel.data.id}`, { token: cashier, expectStatus: 200 });
    check('кассир видит, что его чек удалён', Boolean(cashierSees.data.canceledAt));

    const cancelAgain = await api(`/sales/${toCancel.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    const afterRepeat = await snapshot();
    check('повторное удаление ничего не меняет', cancelAgain.data.canceledAt === canceled.data.canceledAt && afterRepeat.stock === afterCancel.stock);

    const returnCanceled = await api('/returns', {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), saleId: toCancel.data.id, items: [{ saleItemId: toCancel.data.items[0].id, quantity: 1 }] },
    });
    check('возврат по удалённому чеку невозможен', returnCanceled.status === 400, returnCanceled.data?.message);

    const cancelMovements = await api(`/products/${cancelItem.id}/movements`, { token: owner, expectStatus: 200 });
    check('в истории товара — движение «отмена чека»', cancelMovements.data.some((row) => row.kind === 'CANCEL' && row.quantityDelta === 2));

    // Чек «в долг»: долг отменяется и пропадает из списка.
    const debtsBefore = await api('/debts?status=open', { token: owner, expectStatus: 200 });
    const debtSale = await sellForCancel(
      [
        { method: 'CASH', amount: 500 },
        { method: 'DEBT', amount: cancelTotal - 500 },
      ],
      { customer: { name: 'ТЕСТ Отмена долга', phone: '+992 90 000 11 22' } },
    );
    await api(`/sales/${debtSale.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    const debtsAfter = await api('/debts?status=open', { token: owner, expectStatus: 200 });
    check('долг удалённого чека не висит в списке', !debtsAfter.data.debts.some((debt) => debt.saleId === debtSale.data.id));
    check('сумма долгов как до продажи', debtsAfter.data.summary.outstanding === debtsBefore.data.summary.outstanding);
    const canceledDebt = await api(`/debts/${debtSale.data.debt.id}`, { token: owner, expectStatus: 200 });
    check('долг помечен «отменён»', canceledDebt.data.status === 'CANCELED', canceledDebt.data.status);
    const repayCanceled = await api(`/debts/${debtSale.data.debt.id}/payments`, {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), amount: 100, method: 'CASH' },
    });
    check('погасить отменённый долг нельзя', repayCanceled.status === 400, repayCanceled.data?.message);

    // Возврат и погашение уже двигали деньги — такие чеки не удаляются.
    const returnedSale = await sellForCancel([{ method: 'CASH', amount: cancelTotal }]);
    await api('/returns', {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), saleId: returnedSale.data.id, items: [{ saleItemId: returnedSale.data.items[0].id, quantity: 1 }] },
      expectStatus: 201,
    });
    const returnedDto = await api(`/sales/${returnedSale.data.id}`, { token: owner, expectStatus: 200 });
    check('чек с возвратом помечен неудаляемым', returnedDto.data.cancelBlock === 'RETURNED', returnedDto.data.cancelBlock);
    const cancelReturned = await api(`/sales/${returnedSale.data.id}/cancel`, { token: owner, method: 'POST' });
    check('чек с возвратом не удаляется', cancelReturned.status === 400 && /возврат/.test(cancelReturned.data?.message ?? ''), cancelReturned.data?.message);

    const repaidSale = await sellForCancel(
      [
        { method: 'CASH', amount: 500 },
        { method: 'DEBT', amount: cancelTotal - 500 },
      ],
      { customer: { name: 'ТЕСТ Погашенный долг', phone: '+992 90 000 33 44' } },
    );
    await api(`/debts/${repaidSale.data.debt.id}/payments`, {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), amount: 100, method: 'CASH' },
      expectStatus: 201,
    });
    const repaidDto = await api(`/sales/${repaidSale.data.id}`, { token: owner, expectStatus: 200 });
    check('чек с погашением помечен неудаляемым', repaidDto.data.cancelBlock === 'DEBT_REPAID', repaidDto.data.cancelBlock);
    const cancelRepaid = await api(`/sales/${repaidSale.data.id}/cancel`, { token: owner, method: 'POST' });
    check('чек с погашением долга не удаляется', cancelRepaid.status === 400, cancelRepaid.data?.message);
    const missingCancel = await api(`/sales/${uuid()}/cancel`, { token: owner, method: 'POST' });
    check('чужой чек — 404', missingCancel.status === 404);

  }

  section('Фото товаров');
  // Настоящий JPEG начинается байтами FF D8 FF; остальное — наполнитель.
  const jpeg = (bytes, fill) =>
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, fill)]).toString(
      'base64',
    );
  const vector = Buffer.from(new Float32Array(384).fill(0.05).buffer).toString('base64');
  const photoBody = (fill) => ({
    data: jpeg(40_000, fill),
    thumb: jpeg(4_000, fill),
    embedding: vector,
    embeddingModel: 'smoke-model',
  });
  const photosPath = `/products/${generatedProduct.id}/photos`;

  const firstPhoto = await api(photosPath, {
    token: owner,
    method: 'POST',
    body: photoBody(1),
    expectStatus: 201,
  });
  check('владелец добавил фото', firstPhoto.data.photoIds.length === 1);
  const photoId = firstPhoto.data.photoIds[0];

  const cashierPhoto = await api(photosPath, {
    token: cashier,
    method: 'POST',
    body: { data: jpeg(40_000, 2), thumb: jpeg(4_000, 2) },
  });
  check(
    'кассир добавляет фото и без отпечатка',
    cashierPhoto.status === 201 && cashierPhoto.data.photoIds.length === 2,
    `${cashierPhoto.status} ${JSON.stringify(cashierPhoto.data).slice(0, 200)}`,
  );
  check('в ответе кассиру нет закупочной цены', !('averageCost' in cashierPhoto.data));

  await api(photosPath, { token: owner, method: 'POST', body: photoBody(3), expectStatus: 201 });
  const fourth = await api(photosPath, { token: owner, method: 'POST', body: photoBody(4) });
  check('четвёртое фото не принимается', fourth.status === 400, fourth.data?.message);

  const notJpeg = await api(photosPath, {
    token: owner,
    method: 'POST',
    body: { data: Buffer.alloc(400, 1).toString('base64'), thumb: jpeg(4_000, 1) },
  });
  check('не-JPEG отклонён', notJpeg.status === 400, notJpeg.data?.message);

  const thumbResponse = await fetch(`${BASE}/api/photos/${photoId}/thumb`);
  const thumbBytes = Buffer.from(await thumbResponse.arrayBuffer());
  check(
    'копия фото открывается без входа',
    thumbResponse.status === 200 && thumbResponse.headers.get('content-type') === 'image/jpeg',
    `${thumbResponse.status} ${thumbResponse.headers.get('content-type')}`,
  );
  check('копия фото совпадает побайтно', thumbBytes.equals(Buffer.from(jpeg(4_000, 1), 'base64')));
  check(
    'фото кэшируется навсегда',
    thumbResponse.headers.get('cache-control')?.includes('immutable') === true,
  );
  const fullResponse = await fetch(`${BASE}/api/photos/${photoId}`);
  const fullBytes = Buffer.from(await fullResponse.arrayBuffer());
  check('полный кадр открывается', fullResponse.status === 200 && fullBytes.length === 40_000);
  const missingPhoto = await fetch(`${BASE}/api/photos/${uuid()}/thumb`);
  check('чужой адрес фото — 404', missingPhoto.status === 404);

  const photoIndex = await api('/products/photo-index', { token: cashier, expectStatus: 200 });
  const indexed = photoIndex.data.filter((entry) => entry.productId === generatedProduct.id);
  check('в индексе все фото товара', indexed.length === 3, `найдено ${indexed.length}`);
  check(
    'отпечаток сохранён вместе с фото',
    indexed.some((entry) => entry.embedding === vector && entry.embeddingModel === 'smoke-model'),
  );
  const bare = indexed.find((entry) => entry.embedding === null);
  check('фото кассира пока без отпечатка', Boolean(bare));

  const embeddingPath = `/products/photos/${bare?.photoId}/embedding`;
  const healed = await api(embeddingPath, {
    token: cashier,
    method: 'PUT',
    body: { embedding: vector, embeddingModel: 'smoke-model' },
  });
  check('касса дописывает отпечаток', healed.status === 204, `${healed.status}`);
  const brokenVector = await api(embeddingPath, {
    token: cashier,
    method: 'PUT',
    body: { embedding: Buffer.alloc(6, 1).toString('base64'), embeddingModel: 'smoke-model' },
  });
  check('битый отпечаток отклонён', brokenVector.status === 400);
  const healedIndex = await api('/products/photo-index', { token: owner, expectStatus: 200 });
  check(
    'после досчёта отпечатки есть у всех фото',
    healedIndex.data
      .filter((entry) => entry.productId === generatedProduct.id)
      .every((entry) => entry.embedding === vector),
  );

  const removedPhoto = await api(`${photosPath}/${photoId}`, {
    token: cashier,
    method: 'DELETE',
    expectStatus: 200,
  });
  check(
    'кассир удаляет фото',
    removedPhoto.data.photoIds.length === 2 && !removedPhoto.data.photoIds.includes(photoId),
  );
  const goneThumb = await fetch(`${BASE}/api/photos/${photoId}/thumb`);
  check('удалённое фото больше не отдаётся', goneThumb.status === 404);
  const removeAgain = await api(`${photosPath}/${photoId}`, { token: owner, method: 'DELETE' });
  check('повторное удаление — 404', removeAgain.status === 404);

  const race = await Promise.all(
    [11, 12].map((fill) => api(photosPath, { token: owner, method: 'POST', body: photoBody(fill) })),
  );
  const raceStatuses = race.map((result) => result.status).sort();
  check(
    'на последнее место из двух одновременных прошло одно фото',
    raceStatuses[0] === 201 && raceStatuses[1] === 400,
    raceStatuses.join(', '),
  );

  const archivedWithPhoto = await api('/products', {
    token: owner,
    method: 'POST',
    body: { nameRu: `Смоук фото архив ${suffix}`, price: 1000 },
    expectStatus: 201,
  });
  await api(`/products/${archivedWithPhoto.data.id}/photos`, {
    token: owner,
    method: 'POST',
    body: photoBody(20),
    expectStatus: 201,
  });
  await api(`/products/${archivedWithPhoto.data.id}`, {
    token: owner,
    method: 'DELETE',
    expectStatus: 204,
  });
  const indexAfterArchive = await api('/products/photo-index', { token: owner, expectStatus: 200 });
  check(
    'фото товаров из архива не участвуют в распознавании',
    !indexAfterArchive.data.some((entry) => entry.productId === archivedWithPhoto.data.id),
  );

  // Заглушки — не снимки: в распознавании на кассе им не место.
  for (const productId of [generatedProduct.id, archivedWithPhoto.data.id]) {
    const left = await api(`/products/${productId}`, { token: owner, expectStatus: 200 });
    for (const leftId of left.data.photoIds) {
      await api(`/products/${productId}/photos/${leftId}`, {
        token: owner,
        method: 'DELETE',
        expectStatus: 200,
      });
    }
  }

  section('Заказы с сайта');
  // Свой блок: имена здесь не пересекаются с разделами выше.
  {
    const tag = Date.now().toString().slice(-6);
    const localDay = new Date(Date.now() + 5 * 3_600_000).toISOString().slice(0, 10);
    const makeProduct = async (name, price, stock) =>
      (
        await api('/products', {
          token: owner,
          method: 'POST',
          body: { nameRu: `${name} ${tag}`, price, stock },
          expectStatus: 201,
        })
      ).data;
    const stockOf = async (id) => (await api(`/products/${id}`, { token: owner, expectStatus: 200 })).data.stock;
    const siteReport = async () =>
      (await api(`/reports/summary?from=${localDay}&to=${localDay}`, { token: owner, expectStatus: 200 })).data
        .siteOrders;
    const shiftNow = async () => (await api('/shifts/current', { token: cashier, expectStatus: 200 })).data;

    const watch = await makeProduct('Заказ часы', 50_000, 5);
    const strap = await makeProduct('Заказ ремешок', 8_000, 3);
    const box = await makeProduct('Заказ коробка', 2_000, 10);
    const archivedForOrder = await makeProduct('Заказ архив', 1_000, 4);
    await api(`/products/${archivedForOrder.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });

    const customer = { customerName: `Заказчик ${tag}`, customerPhone: `+992 93 ${tag.slice(0, 3)} ${tag.slice(3)}` };
    const orderBody = {
      ...customer,
      address: 'Душанбе, Рудаки 10',
      comment: 'Позвонить перед доставкой',
      items: [
        { productId: watch.id, quantity: 2, discount: 0 },
        { productId: strap.id, quantity: 1, discount: 500 },
      ],
    };

    const created = await api('/orders', { token: cashier, method: 'POST', body: orderBody, expectStatus: 201 });
    const order = created.data;
    check('кассир внёс заказ', order.status === 'NEW' && order.number > 0, `№ ${order.number}`);
    check('сумма заказа со скидкой', order.total === 50_000 * 2 + 8_000 - 500, money(order.total));
    check('в заказе адрес и комментарий', order.address === 'Душанбе, Рудаки 10' && order.comment === 'Позвонить перед доставкой');
    check('видно, кто внёс', order.createdByName === cashierLogin.data.user.fullName, order.createdByName);
    check('часы забронированы', (await stockOf(watch.id)) === 3);
    check('ремешок забронирован', (await stockOf(strap.id)) === 2);

    const movements = await api(`/products/${watch.id}/movements`, { token: owner, expectStatus: 200 });
    check(
      'бронь в истории товара',
      movements.data.some((row) => row.kind === 'ORDER_RESERVE' && row.quantityDelta === -2 && row.referenceId === order.id),
    );

    const tooMany = await api('/orders', {
      token: cashier,
      method: 'POST',
      body: { ...orderBody, items: [{ productId: watch.id, quantity: 4, discount: 0 }] },
    });
    check('больше остатка не забронировать', tooMany.status === 400 && /осталось 3 шт/.test(tooMany.data?.message ?? ''), tooMany.data?.message);
    const archivedOrder = await api('/orders', {
      token: cashier,
      method: 'POST',
      body: { ...orderBody, items: [{ productId: archivedForOrder.id, quantity: 1, discount: 0 }] },
    });
    check('товар из архива в заказ не добавить', archivedOrder.status === 400, `${archivedOrder.status}`);
    const bigDiscount = await api('/orders', {
      token: cashier,
      method: 'POST',
      body: { ...orderBody, items: [{ productId: box.id, quantity: 1, discount: 1_900 }] },
    });
    check('кассиру скидку больше лимита не дать', bigDiscount.status === 403, `${bigDiscount.status}`);
    const emptyOrder = await api('/orders', { token: cashier, method: 'POST', body: { ...orderBody, items: [] } });
    check('пустой заказ не принимается', emptyOrder.status === 400);
    check('после отказов бронь не изменилась', (await stockOf(watch.id)) === 3 && (await stockOf(box.id)) === 10);

    const list = await api(`/orders?status=NEW&search=${encodeURIComponent(customer.customerName)}`, { token: cashier, expectStatus: 200 });
    check('заказ в списке новых', list.data.items.some((row) => row.id === order.id));
    check('счётчик вкладки «Новые»', list.data.counts.NEW >= 1 && list.data.total >= 1, JSON.stringify(list.data.counts));
    const byPhone = await api(`/orders?status=NEW&search=${tag}`, { token: cashier, expectStatus: 200 });
    check('поиск по цифрам телефона', byPhone.data.items.some((row) => row.id === order.id));
    const byNumber = await api(`/orders?status=NEW&search=${order.number}`, { token: cashier, expectStatus: 200 });
    check('поиск по номеру заказа', byNumber.data.items.some((row) => row.id === order.id));
    const firstPage = await api('/orders?status=NEW&page=1&pageSize=1', { token: cashier, expectStatus: 200 });
    check('страница заказов по размеру', firstPage.data.items.length === 1 && firstPage.data.pageSize === 1);

    // Правка: цена часов в каталоге выросла, но клиенту обещали прежнюю.
    await api(`/products/${watch.id}`, { token: owner, method: 'PATCH', body: { price: 60_000 }, expectStatus: 200 });
    const edited = await api(`/orders/${order.id}`, {
      token: cashier,
      method: 'PUT',
      body: {
        ...orderBody,
        address: 'Душанбе, Сомони 5',
        items: [
          { productId: watch.id, quantity: 1, discount: 0 },
          { productId: box.id, quantity: 3, discount: 0 },
        ],
      },
      expectStatus: 200,
    });
    check('заказ изменён', edited.data.address === 'Душанбе, Сомони 5' && edited.data.items.length === 2);
    check(
      'цена часов осталась обещанной',
      edited.data.items.find((item) => item.productId === watch.id)?.unitPrice === 50_000,
    );
    check('новая сумма заказа', edited.data.total === 50_000 + 2_000 * 3, money(edited.data.total));
    check('бронь часов уменьшилась', (await stockOf(watch.id)) === 4);
    check('ремешок вернулся на склад', (await stockOf(strap.id)) === 3);
    check('коробки забронированы', (await stockOf(box.id)) === 7);

    const cashierCancel = await api(`/orders/${order.id}/cancel`, { token: cashier, method: 'POST' });
    check('кассир удалить заказ не может', cashierCancel.status === 403, `${cashierCancel.status}`);

    // Продажа заказа кассиром в его смене.
    const shiftBefore = await shiftNow();
    const siteBefore = await siteReport();
    const saleOfOrderId = uuid();
    const sold = await api(`/orders/${order.id}/sell`, {
      token: cashier,
      method: 'POST',
      body: { id: saleOfOrderId, payments: [{ method: 'CASH', amount: edited.data.total }] },
      expectStatus: 201,
    });
    check('заказ продан чеком', sold.data.orderId === order.id && sold.data.orderNumber === order.number);
    check('чек на сумму заказа', sold.data.total === edited.data.total, money(sold.data.total));
    const soldOrder = await api(`/orders/${order.id}`, { token: cashier, expectStatus: 200 });
    check('заказ в проданных, со ссылкой на чек', soldOrder.data.status === 'SOLD' && soldOrder.data.sale?.number === sold.data.number);
    check('склад после продажи не изменился', (await stockOf(watch.id)) === 4 && (await stockOf(box.id)) === 7);
    const watchMoves = await api(`/products/${watch.id}/movements`, { token: owner, expectStatus: 200 });
    check(
      'в истории снятие брони и продажа',
      watchMoves.data.some((row) => row.kind === 'ORDER_RELEASE' && row.referenceId === order.id) &&
        watchMoves.data.some((row) => row.kind === 'SALE' && row.referenceId === saleOfOrderId),
    );
    const shiftAfter = await shiftNow();
    check('смена: оборот вырос на заказ', shiftAfter.salesTotal === shiftBefore.salesTotal + edited.data.total);
    check('смена: наличные выросли', shiftAfter.expectedCash === shiftBefore.expectedCash + edited.data.total);
    const siteAfter = await siteReport();
    check('отчёт: продажа с сайта учтена', siteAfter.count === siteBefore.count + 1 && siteAfter.total === siteBefore.total + edited.data.total);

    const repeatSell = await api(`/orders/${order.id}/sell`, {
      token: cashier,
      method: 'POST',
      body: { id: saleOfOrderId, payments: [{ method: 'CASH', amount: edited.data.total }] },
      expectStatus: 201,
    });
    check('повтор продажи не создаёт второй чек', repeatSell.data.number === sold.data.number);
    const sellAgain = await api(`/orders/${order.id}/sell`, {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), payments: [{ method: 'CASH', amount: edited.data.total }] },
    });
    check('проданный заказ второй раз не продать', sellAgain.status === 400, sellAgain.data?.message);
    const editSold = await api(`/orders/${order.id}`, { token: cashier, method: 'PUT', body: orderBody });
    check('проданный заказ не правится', editSold.status === 400);
    const cancelSold = await api(`/orders/${order.id}/cancel`, { token: owner, method: 'POST' });
    check('проданный заказ удаляется только через чек', cancelSold.status === 400, cancelSold.data?.message);

    const historyRow = await api(`/sales?search=${sold.data.number}`, { token: owner, expectStatus: 200 });
    check('в истории продаж видно номер заказа', historyRow.data[0]?.orderNumber === order.number);

    // Чек заказа удалили — заказ снова новый, товар снова в брони.
    await api(`/sales/${saleOfOrderId}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    const reopened = await api(`/orders/${order.id}`, { token: cashier, expectStatus: 200 });
    check('после удаления чека заказ снова новый', reopened.data.status === 'NEW' && reopened.data.sale === null);
    check('бронь осталась за заказом', (await stockOf(watch.id)) === 4 && (await stockOf(box.id)) === 7);
    const shiftReverted = await shiftNow();
    check('смена: оборот вернулся', shiftReverted.salesTotal === shiftBefore.salesTotal);
    check('отчёт: продажа с сайта ушла', (await siteReport()).count === siteBefore.count);

    // Вторая продажа — в долг клиенту заказа, со смс не мешающим продаже.
    const debtSale = await api(`/orders/${order.id}/sell`, {
      token: cashier,
      method: 'POST',
      body: {
        id: uuid(),
        payments: [
          { method: 'CASH', amount: 10_000 },
          { method: 'DEBT', amount: edited.data.total - 10_000 },
        ],
        customer: { name: customer.customerName, phone: customer.customerPhone },
      },
      expectStatus: 201,
    });
    check('заказ продан в долг', debtSale.data.debt?.customerName === customer.customerName);
    check('долг на остаток', edited.data.total - 10_000 === debtSale.data.payments.find((p) => p.method === 'DEBT')?.amount);

    // Второй заказ: удаление владельцем.
    const second = await api('/orders', {
      token: owner,
      method: 'POST',
      body: { ...customer, items: [{ productId: strap.id, quantity: 2, discount: 0 }] },
      expectStatus: 201,
    });
    check('ремешки забронированы вторым заказом', (await stockOf(strap.id)) === 1);
    const canceled = await api(`/orders/${second.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    check('владелец удалил заказ', canceled.data.status === 'CANCELED' && canceled.data.canceledByName === ownerLogin.data.user.fullName);
    check('бронь снята, ремешки на складе', (await stockOf(strap.id)) === 3);
    const canceledAgain = await api(`/orders/${second.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
    check('повторное удаление ничего не меняет', canceledAgain.data.status === 'CANCELED' && (await stockOf(strap.id)) === 3);
    const sellCanceled = await api(`/orders/${second.data.id}/sell`, {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), payments: [{ method: 'CASH', amount: second.data.total }] },
    });
    check('удалённый заказ не продать', sellCanceled.status === 400);
    const canceledTab = await api(`/orders?status=CANCELED&search=${encodeURIComponent(customer.customerName)}`, {
      token: owner,
      expectStatus: 200,
    });
    check('заказ на вкладке «Удалённые»', canceledTab.data.items.some((row) => row.id === second.data.id));
    const unknownOrder = await api(`/orders/${uuid()}`, { token: owner });
    check('чужой номер — 404', unknownOrder.status === 404);
  }

  section('Фото в строке чека');
  // Свой блок: имена здесь не пересекаются с разделами выше.
  {
    const tag = Date.now().toString().slice(-6);
    const make = async (name, price) =>
      (
        await api('/products', {
          token: owner,
          method: 'POST',
          body: { nameRu: `${name} ${tag}`, price, stock: 5 },
          expectStatus: 201,
        })
      ).data;
    const addPhoto = async (productId, fill) =>
      (
        await api(`/products/${productId}/photos`, {
          token: owner,
          method: 'POST',
          body: photoBody(fill),
          expectStatus: 201,
        })
      ).data.photoIds[0];
    const sell = async (items) =>
      (
        await api('/sales', {
          token: cashier,
          method: 'POST',
          body: {
            id: uuid(),
            items: items.map((product) => ({
              productId: product.id,
              quantity: 1,
              unitPrice: product.price,
              discount: 0,
            })),
            orderDiscount: 0,
            payments: [{ method: 'CASH', amount: items.reduce((sum, product) => sum + product.price, 0) }],
          },
          expectStatus: 201,
        })
      ).data;

    const cheap = await make('Фото батарейка', 500);
    const pricey = await make('Фото часы', 90_000);
    const bare = await make('Фото без снимка', 200_000);
    const cheapPhoto = await addPhoto(cheap.id, 7);
    const priceyPhoto = await addPhoto(pricey.id, 8);

    const both = await sell([cheap, pricey]);
    check('в строке — фото самого дорогого товара', both.coverPhotoId === priceyPhoto);
    const withBare = await sell([cheap, bare]);
    check('самый дорогой без фото — фото следующего', withBare.coverPhotoId === cheapPhoto);
    const onlyBare = await sell([bare]);
    check('фото нет ни у одного — значок чека', onlyBare.coverPhotoId === null);

    const listed = await api(`/sales?search=${both.number}`, { token: owner, expectStatus: 200 });
    check('фото и в истории продаж', listed.data[0]?.coverPhotoId === priceyPhoto);
    const paged = await api(`/sales?search=${both.number}&page=1`, { token: cashier, expectStatus: 200 });
    check('и на странице истории у кассира', paged.data.items[0]?.coverPhotoId === priceyPhoto);

    const order = await api('/orders', {
      token: cashier,
      method: 'POST',
      body: {
        customerName: `Фото клиент ${tag}`,
        customerPhone: '+992 90 111 22 33',
        items: [
          { productId: cheap.id, quantity: 1, discount: 0 },
          { productId: pricey.id, quantity: 1, discount: 0 },
        ],
      },
      expectStatus: 201,
    });
    check('и у заказа с сайта', order.data.coverPhotoId === priceyPhoto);
    await api(`/orders/${order.data.id}/cancel`, { token: owner, method: 'POST', expectStatus: 201 });
  }

  section('Страницы по 10');
  {
    const page1 = await api('/sales?page=1&pageSize=3', { token: owner, expectStatus: 200 });
    const page2 = await api('/sales?page=2&pageSize=3', { token: owner, expectStatus: 200 });
    check('история: страница из трёх чеков', page1.data.items.length === 3 && page1.data.pageSize === 3);
    check('история: всего чеков больше страницы', page1.data.total > 3, `${page1.data.total}`);
    const overlap = page1.data.items.filter((row) => page2.data.items.some((other) => other.id === row.id));
    check('история: страницы не повторяются', overlap.length === 0);
    const legacy = await api('/sales', { token: owner, expectStatus: 200 });
    check('история без страницы — как раньше, список', Array.isArray(legacy.data));
    const badPage = await api('/sales?page=0', { token: owner });
    check('нулевая страница отклонена', badPage.status === 400);

    const purchasesPage = await api('/purchases?page=1&pageSize=1', { token: owner, expectStatus: 200 });
    check('приход: страница', purchasesPage.data.items.length === 1 && purchasesPage.data.total >= 1);
    const debtsPage = await api('/debts?status=all&page=1&pageSize=1', { token: owner, expectStatus: 200 });
    check('долги: страница', debtsPage.data.debts.length === 1 && debtsPage.data.total >= 1);
    check('долги: сводка на месте', typeof debtsPage.data.summary.outstanding === 'number');
  }

  section('Смс-чек');
  {
    const status = await api('/sms/status', { token: owner, expectStatus: 200 });
    const cashierStatus = await api('/sms/status', { token: cashier });
    check('кассиру раздел смс закрыт', cashierStatus.status === 403);

    if (!status.data.configured) {
      console.log('  ··   сервер без PAYOM_TOKEN — проверка смс пропущена');
    } else {
      const mock = await startPayomMock(3099).catch(() => null);
      const sentList = async () => (await (await fetch('http://127.0.0.1:3099/__sent')).json());
      const waitFor = async (predicate, timeout = 8_000) => {
        const started = Date.now();
        while (Date.now() - started < timeout) {
          const value = await predicate();
          if (value) return value;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        return null;
      };

      const off = await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: null }, expectStatus: 200 });
      check('без имени отправителя смс не готовы', (await api('/settings', { token: cashier, expectStatus: 200 })).data.smsReady === false);
      check('payom пускает сервер: баланс виден', off.data.reachable === true && off.data.balance === '100.50', off.data.error ?? '');
      check(
        'список имён payom не отдаёт — имя вписывается руками',
        off.data.senderNamesAvailable === false && off.data.senderNames.length === 0 && off.data.error === null,
      );

      const on = await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: MOCK_SENDER }, expectStatus: 200 });
      check('имя отправителя сохранено', on.data.senderName === MOCK_SENDER && on.data.enabled);
      check('смс готовы — касса покажет поле телефона', (await api('/settings', { token: cashier, expectStatus: 200 })).data.smsReady === true);

      const smsItem = products.data.find((item) => item.stock > 5 && item.price > 0) ?? glassItem;
      const sellWithSms = (sms) =>
        api('/sales', {
          token: cashier,
          method: 'POST',
          body: {
            id: uuid(),
            items: [{ productId: smsItem.id, quantity: 1, unitPrice: smsItem.price, discount: 0 }],
            orderDiscount: 0,
            payments: [{ method: 'CASH', amount: smsItem.price }],
            sms,
          },
          expectStatus: 201,
        });

      const ru = await sellWithSms({ phone: '90 777 12 34', lang: 'ru' });
      check('смс-чек поставлен в очередь', ru.data.sms?.phone === '+992907771234', JSON.stringify(ru.data.sms));
      const ruSent = await waitFor(async () => (await sentList()).find((row) => row.text.includes(`№${ru.data.number} `)));
      check('payom получил смс-чек', Boolean(ruSent));
      check(
        'текст: номер, сумма и спасибо',
        ruSent?.text === `Магазин ${(await api('/settings', { token: owner })).data.storeName}: чек №${ru.data.number} на ${money(smsItem.price).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')} с. Спасибо за покупку!`,
        ruSent?.text,
      );
      check('отправитель — выбранное имя', ruSent?.senderName === MOCK_SENDER && ruSent?.telephone === '+992907771234');
      const delivered = await waitFor(async () => {
        const row = (await api(`/sales/${ru.data.id}`, { token: cashier })).data;
        return row.sms?.status === 'DELIVERED' ? row : null;
      });
      check('в чеке видно: смс доставлено', Boolean(delivered));

      const tj = await sellWithSms({ phone: '+992 93 555 66 77', lang: 'tj' });
      const tjSent = await waitFor(async () => (await sentList()).find((row) => row.text.includes(`№${tj.data.number} `)));
      check('смс по-таджикски', /^Мағозаи .+: чеки №\d+ ба маблағи .+ с\. Ташаккур барои харид!$/.test(tjSent?.text ?? ''), tjSent?.text);

      const rejected = await sellWithSms({ phone: '+992 00 000 00 00', lang: 'ru' });
      const failed = await waitFor(async () => {
        const row = (await api(`/sales/${rejected.data.id}`, { token: cashier })).data;
        return row.sms?.status === 'FAILED' ? row : null;
      });
      check('отказ payom виден в чеке', /Номер не обслуживается/.test(failed?.sms?.error ?? ''), failed?.sms?.error);
      check('чек при этом проведён', rejected.data.number > 0 && !rejected.data.canceledAt);

      const lost = await sellWithSms({ phone: '+992 11 111 11 11', lang: 'ru' });
      const undelivered = await waitFor(async () => {
        const row = (await api(`/sales/${lost.data.id}`, { token: cashier })).data;
        return row.sms?.status === 'FAILED' ? row : null;
      });
      check('недоставленное смс помечено', /номер недоступен/.test(undelivered?.sms?.error ?? ''), undelivered?.sms?.error);

      const badPhone = await api('/sales', {
        token: cashier,
        method: 'POST',
        body: {
          id: uuid(),
          items: [{ productId: smsItem.id, quantity: 1, unitPrice: smsItem.price, discount: 0 }],
          orderDiscount: 0,
          payments: [{ method: 'CASH', amount: smsItem.price }],
          sms: { phone: '12345', lang: 'ru' },
        },
      });
      check('неверный номер для смс отклонён', badPhone.status === 400 && /\+992 и 9 цифр/.test(badPhone.data?.message ?? ''), badPhone.data?.message);

      await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: false, senderName: MOCK_SENDER }, expectStatus: 200 });
      check('выключенные смс — касса не покажет поле', (await api('/settings', { token: cashier })).data.smsReady === false);
      const whileOff = await sellWithSms({ phone: '90 777 00 01', lang: 'ru' });
      check('смс при выключенных не уходит', whileOff.data.sms?.status === 'FAILED' && /выключены/.test(whileOff.data.sms?.error ?? ''), JSON.stringify(whileOff.data.sms));

      const test = await api('/sms/test', { token: owner, method: 'POST', body: { phone: '90 777 99 99', lang: 'ru' }, expectStatus: 201 });
      check('пробная смс уходит и при выключенных чеках', test.data.status === 'SENT', JSON.stringify(test.data));
      const cashierTest = await api('/sms/test', { token: cashier, method: 'POST', body: { phone: '90 777 99 99' } });
      check('кассиру пробная смс закрыта', cashierTest.status === 403);
      const journal = await api('/sms/status', { token: owner, expectStatus: 200 });
      check('журнал последних смс', journal.data.recent.length >= 5 && journal.data.recent[0].text.includes('проверка'));

      // Имя, которое payom ещё не одобрил: смс не уходит, и видно почему.
      await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: 'Chrono.tj' }, expectStatus: 200 });
      const unapproved = await api('/sms/test', { token: owner, method: 'POST', body: { phone: '90 777 99 98', lang: 'ru' }, expectStatus: 201 });
      check('неодобренное имя — смс не ушло, причина видна', unapproved.data.status === 'FAILED' && /не одобрено/.test(unapproved.data.error ?? ''), unapproved.data.error);
      await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: MOCK_SENDER }, expectStatus: 200 });

      // Уведомления о доставке: чужой адрес — 404, свой — принимается.
      const { createHmac } = await import('node:crypto');
      const key = createHmac('sha256', 'test-payom-token').update('payom-delivery-webhook').digest('hex').slice(0, 40);
      const forged = await fetch(`${BASE}/api/sms/webhook/${'0'.repeat(40)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'x', deliveryStatus: 'DELIVERED' }),
      });
      check('чужой адрес уведомлений — 404', forged.status === 404, `${forged.status}`);
      const unknownNotice = await fetch(`${BASE}/api/sms/webhook/${key}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'нет-такого', deliveryStatus: 'DELIVERED' }),
      });
      check('незнакомое смс в уведомлении — принято без изменений', unknownNotice.status === 200);
      const sentToday = (await sentList()).filter((row) => row.webhookUrl);
      check('сервер передаёт payom адрес для уведомлений', sentToday.length > 0 && sentToday[0].webhookUrl.endsWith(`/api/sms/webhook/${key}`), sentToday[0]?.webhookUrl);

      // Смс уходят с сервера — продажа заказа тоже может отправить смс-чек.
      const smsOrderProduct = await api('/products', {
        token: owner,
        method: 'POST',
        body: { nameRu: `Смс заказ ${Date.now().toString().slice(-6)}`, price: 3_000, stock: 2 },
        expectStatus: 201,
      });
      await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: MOCK_SENDER }, expectStatus: 200 });
      const smsOrder = await api('/orders', {
        token: cashier,
        method: 'POST',
        body: { customerName: 'Смс клиент', customerPhone: '+992 90 888 11 22', items: [{ productId: smsOrderProduct.data.id, quantity: 1, discount: 0 }] },
        expectStatus: 201,
      });
      const smsOrderSale = await api(`/orders/${smsOrder.data.id}/sell`, {
        token: cashier,
        method: 'POST',
        body: { id: uuid(), payments: [{ method: 'CASH', amount: 3_000 }], sms: { phone: '+992 90 888 11 22', lang: 'ru' } },
        expectStatus: 201,
      });
      const orderSms = await waitFor(async () => (await sentList()).find((row) => row.text.includes(`№${smsOrderSale.data.number} `)));
      check('смс-чек и у проданного заказа', orderSms?.telephone === '+992908881122');

      await api('/sms/settings', { token: owner, method: 'PUT', body: { enabled: true, senderName: null }, expectStatus: 200 });
      mock?.server.close();
    }
  }

  section('Расходы');
  {
    const localDay = (offset) =>
      new Date(Date.now() + 5 * 3600 * 1000 + offset * 86_400_000).toISOString().slice(0, 10);
    const yesterday = localDay(-1);
    const tomorrow = localDay(1);
    const ownerName = ownerLogin.data.user.fullName;
    const cashierName = cashierLogin.data.user.fullName;

    const categories = await api('/expense-categories', { token: cashier, expectStatus: 200 });
    const codes = ['RENT', 'SALARY', 'UTILITIES', 'DELIVERY', 'ADS', 'HOUSEHOLD', 'OTHER'];
    check('готовые статьи на месте', codes.every((code) => categories.data.some((row) => row.code === code)));
    check('«Прочее» — последней', categories.data.at(-1)?.code === 'OTHER');
    const rent = categories.data.find((row) => row.code === 'RENT');
    const delivery = categories.data.find((row) => row.code === 'DELIVERY');

    const cashierCategory = await api('/expense-categories', {
      token: cashier,
      method: 'POST',
      body: { name: 'Статья кассира' },
    });
    check('свою статью кассир не добавляет', cashierCategory.status === 403);
    // Название одно на все прогоны: статьи не удаляются, и новые на каждый
    // прогон засоряли бы список. Со второго прогона статья уже есть.
    const customName = 'ТЕСТ статья проверки';
    const created = await api('/expense-categories', {
      token: owner,
      method: 'POST',
      body: { name: customName },
    });
    const custom =
      created.status === 201
        ? created
        : {
            data: (await api('/expense-categories', { token: owner })).data.find(
              (row) => row.name === customName,
            ),
          };
    check(
      'своя статья добавлена, без кода',
      [201, 409].includes(created.status) && custom.data?.code === null,
      `${created.status}`,
    );
    const sameName = await api('/expense-categories', {
      token: owner,
      method: 'POST',
      body: { name: customName.toLowerCase() },
    });
    check('та же статья в другом регистре отклонена', sameName.status === 409, sameName.data?.message);
    const shortName = await api('/expense-categories', { token: owner, method: 'POST', body: { name: 'Я' } });
    check('статья из одной буквы отклонена', shortName.status === 400);

    const { io } = await import('socket.io-client');
    const socket = io(BASE, { auth: { token: owner }, transports: ['websocket'] });
    await new Promise((resolve) => {
      socket.on('connect', resolve);
      setTimeout(resolve, 5000);
    });
    const announced = new Promise((resolve) => {
      socket.on('expense.changed', resolve);
      setTimeout(() => resolve(null), 5000);
    });

    const shiftBefore = (await api('/shifts/current', { token: cashier, expectStatus: 200 })).data;
    const cashBody = {
      id: uuid(),
      amount: 1500,
      categoryId: delivery.id,
      comment: 'Доставка ҷузъҳо',
      fromCash: true,
    };
    const cashExpense = await api('/expenses', {
      token: cashier,
      method: 'POST',
      body: cashBody,
      expectStatus: 201,
    });
    check(
      'кассир записал расход из кассы',
      cashExpense.data.shiftId === shiftBefore.id && cashExpense.data.spentOn === today,
    );
    check('комментарий по-таджикски цел', cashExpense.data.comment === 'Доставка ҷузъҳо');
    check('имя записавшего снято', cashExpense.data.createdByName === cashierName);
    const event = await announced;
    check('о расходе пришло событие', event?.expenseId === cashExpense.data.id && event?.shiftId === shiftBefore.id);
    socket.close();

    // Ответ потерялся, касса повторила запрос с тем же ключом.
    const repeat = await api('/expenses', { token: cashier, method: 'POST', body: cashBody });
    check('повтор не записывает расход дважды', repeat.data?.id === cashExpense.data.id);
    const foreignRepeat = await api('/expenses', { token: owner, method: 'POST', body: cashBody });
    check('чужой ключ расхода не принимается', foreignRepeat.status === 400);

    const shiftAfter = (await api('/shifts/current', { token: cashier, expectStatus: 200 })).data;
    check(
      'расход из кассы уменьшил «Должно быть в кассе»',
      shiftAfter.expectedCash === shiftBefore.expectedCash - 1500,
      `${money(shiftAfter.expectedCash)} vs ${money(shiftBefore.expectedCash - 1500)}`,
    );
    check(
      'смена считает расходы из кассы',
      shiftAfter.expensesCash === shiftBefore.expensesCash + 1500 &&
        shiftAfter.expensesCashCount === shiftBefore.expensesCashCount + 1,
    );

    const tooMuch = await api('/expenses', {
      token: cashier,
      method: 'POST',
      body: {
        id: uuid(),
        amount: shiftAfter.expectedCash + 1,
        categoryId: delivery.id,
        fromCash: true,
      },
    });
    check(
      'больше, чем в кассе, не выдать',
      tooMuch.status === 400 && /В кассе по расчёту только/.test(tooMuch.data?.message ?? ''),
      tooMuch.data?.message,
    );

    const notCash = await api('/expenses', {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), amount: 30000, categoryId: rent.id, fromCash: false },
      expectStatus: 201,
    });
    const shiftNotCash = (await api('/shifts/current', { token: cashier })).data;
    check('расход не из кассы кассу не трогает', shiftNotCash.expectedCash === shiftAfter.expectedCash);
    check('у расхода не из кассы нет смены', notCash.data.shiftId === null);

    const cashierBackdated = await api('/expenses', {
      token: cashier,
      method: 'POST',
      body: { id: uuid(), amount: 100, categoryId: rent.id, fromCash: false, spentOn: yesterday },
    });
    check('кассир не ставит другую дату', cashierBackdated.status === 403);
    const cashBackdated = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: { id: uuid(), amount: 100, categoryId: rent.id, fromCash: true, spentOn: yesterday },
    });
    check('расход из кассы — только сегодняшний', cashBackdated.status === 400);
    const future = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: { id: uuid(), amount: 100, categoryId: rent.id, fromCash: false, spentOn: tomorrow },
    });
    check('будущая дата отклонена', future.status === 400);
    const tooOld = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: { id: uuid(), amount: 100, categoryId: rent.id, fromCash: false, spentOn: localDay(-30) },
    });
    check('задним числом — не дальше 30 дней', tooOld.status === 400, tooOld.data?.message);
    const oldest = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: { id: uuid(), amount: 100, categoryId: rent.id, fromCash: false, spentOn: localDay(-29) },
    });
    check('ровно 30-й день назад ещё можно', oldest.status === 201, oldest.data?.message);
    const zero = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: { id: uuid(), amount: 0, categoryId: rent.id, fromCash: false },
    });
    check('нулевой расход отклонён', zero.status === 400);

    const backdated = await api('/expenses', {
      token: owner,
      method: 'POST',
      body: {
        id: uuid(),
        amount: 250000,
        categoryId: custom.data.id,
        fromCash: false,
        spentOn: yesterday,
        comment: 'ТЕСТ задним числом',
      },
      expectStatus: 201,
    });
    check(
      'владелец записал задним числом',
      backdated.data.spentOn === yesterday && backdated.data.category.id === custom.data.id,
    );

    const cashierList = await api(`/expenses?from=${yesterday}&to=${today}&pageSize=100`, {
      token: cashier,
      expectStatus: 200,
    });
    check(
      'кассир видит только свои расходы',
      cashierList.data.items.length > 0 &&
        cashierList.data.items.every((row) => row.createdByName === cashierName) &&
        !cashierList.data.items.some((row) => row.id === backdated.data.id),
    );
    check('кассир не видит удалённые', (await api('/expenses?status=DELETED', { token: cashier })).status === 403);

    const ownerList = await api(`/expenses?from=${yesterday}&to=${today}&pageSize=100`, {
      token: owner,
      expectStatus: 200,
    });
    const ids = ownerList.data.items.map((row) => row.id);
    check('владелец видит расходы кассира', ids.includes(cashExpense.data.id));
    check('свежие сверху', ids.indexOf(notCash.data.id) < ids.indexOf(backdated.data.id));
    if (ownerList.data.total <= 100) {
      check(
        'сумма за период — по всем строкам',
        ownerList.data.sum === ownerList.data.items.reduce((sum, row) => sum + row.amount, 0),
      );
    }
    const onePage = await api('/expenses?page=1&pageSize=1', { token: owner, expectStatus: 200 });
    check('расходы: страница по одному', onePage.data.items.length === 1 && onePage.data.total >= 3);
    const halfPeriod = await api(`/expenses?from=${today}`, { token: owner });
    check('период только с одной датой отклонён', halfPeriod.status === 400);

    const editBody = { amount: 2000, categoryId: rent.id, comment: 'Исправлено' };
    const cashierEdit = await api(`/expenses/${cashExpense.data.id}`, {
      token: cashier,
      method: 'PUT',
      body: editBody,
    });
    check('кассир не правит расход', cashierEdit.status === 403);
    const cashierDelete = await api(`/expenses/${cashExpense.data.id}`, { token: cashier, method: 'DELETE' });
    check('кассир не удаляет расход', cashierDelete.status === 403);
    const moveCashDate = await api(`/expenses/${cashExpense.data.id}`, {
      token: owner,
      method: 'PUT',
      body: { ...editBody, spentOn: yesterday },
    });
    check('дату расхода из кассы не сменить', moveCashDate.status === 400);
    const overEdit = await api(`/expenses/${cashExpense.data.id}`, {
      token: owner,
      method: 'PUT',
      body: { ...editBody, amount: 1500 + shiftAfter.expectedCash + 1 },
    });
    check('правкой не выдать из кассы больше, чем в ней', overEdit.status === 400, overEdit.data?.message);

    const edited = await api(`/expenses/${cashExpense.data.id}`, {
      token: owner,
      method: 'PUT',
      body: editBody,
      expectStatus: 200,
    });
    check(
      'владелец исправил расход',
      edited.data.amount === 2000 && edited.data.category.code === 'RENT' && edited.data.comment === 'Исправлено',
    );
    const shiftEdited = (await api('/shifts/current', { token: cashier })).data;
    check('правка суммы видна в кассе', shiftEdited.expectedCash === shiftBefore.expectedCash - 2000);

    const movedBack = await api(`/expenses/${backdated.data.id}`, {
      token: owner,
      method: 'PUT',
      body: { amount: 250000, categoryId: custom.data.id, spentOn: localDay(-2) },
      expectStatus: 200,
    });
    check('дату расхода не из кассы владелец меняет', movedBack.data.spentOn === localDay(-2));
    const movedTooFar = await api(`/expenses/${backdated.data.id}`, {
      token: owner,
      method: 'PUT',
      body: { amount: 250000, categoryId: custom.data.id, spentOn: localDay(-31) },
    });
    check('правкой не увести дату дальше 30 дней', movedTooFar.status === 400);

    const removed = await api(`/expenses/${cashExpense.data.id}`, {
      token: owner,
      method: 'DELETE',
      expectStatus: 200,
    });
    check('удалён с отметкой, кто удалил', Boolean(removed.data.deletedAt) && removed.data.deletedByName === ownerName);
    const shiftRestored = (await api('/shifts/current', { token: cashier })).data;
    check('удалённый расход в кассе не считается', shiftRestored.expectedCash === shiftBefore.expectedCash);
    const twice = await api(`/expenses/${cashExpense.data.id}`, { token: owner, method: 'DELETE' });
    check('дважды не удалить', twice.status === 400);
    const editDeleted = await api(`/expenses/${cashExpense.data.id}`, {
      token: owner,
      method: 'PUT',
      body: editBody,
    });
    check('удалённый не исправить', editDeleted.status === 400);

    const deletedTab = await api(`/expenses?status=DELETED&from=${today}&to=${today}`, {
      token: owner,
      expectStatus: 200,
    });
    check('удалённый — на вкладке «Удалённые»', deletedTab.data.items.some((row) => row.id === cashExpense.data.id));
    check('счётчики вкладок', deletedTab.data.counts.DELETED >= 1 && deletedTab.data.counts.ACTIVE >= 1);

    const todayActive = await api(`/expenses?from=${today}&to=${today}&pageSize=100`, { token: owner });
    check('удалённый не среди действующих', !todayActive.data.items.some((row) => row.id === cashExpense.data.id));
    const todayReport = await api(`/reports/summary?from=${today}&to=${today}`, {
      token: owner,
      expectStatus: 200,
    });
    check(
      'отчёт: расходы дня без удалённых',
      todayReport.data.expenses.total === todayActive.data.sum,
      `${money(todayReport.data.expenses.total)} vs ${money(todayActive.data.sum)}`,
    );
    check(
      'отчёт: чистая прибыль — прибыль минус расходы',
      todayReport.data.netProfit === todayReport.data.profit - todayReport.data.expenses.total,
    );
    const twoDays = await api(`/reports/summary?from=${localDay(-2)}&to=${localDay(-2)}`, {
      token: owner,
      expectStatus: 200,
    });
    check(
      'отчёт: расход — в день расхода, а не записи',
      twoDays.data.expenses.byCategory.some((row) => row.categoryId === custom.data.id && row.amount === 250000),
    );
    check(
      'отчёт: статьи сходятся с итогом',
      twoDays.data.expenses.byCategory.reduce((sum, row) => sum + row.amount, 0) ===
        twoDays.data.expenses.total,
    );

    // Действующие расходы проверки убираются: иначе каждый прогон добавлял бы
    // их в отчёты и на экран «Расходы».
    for (const id of [notCash.data.id, backdated.data.id, oldest.data.id]) {
      await api(`/expenses/${id}`, { token: owner, method: 'DELETE', expectStatus: 200 });
    }
  }

  section('Остатки по категориям');
  {
    const tag = Date.now().toString().slice(-6);
    const category = await api('/categories', {
      token: owner,
      method: 'POST',
      body: { nameRu: `Сводка ${tag}` },
      expectStatus: 201,
    });
    const make = async (name, stock) =>
      (
        await api('/products', {
          token: owner,
          method: 'POST',
          body: { nameRu: `${name} ${tag}`, price: 1000, stock, categoryId: category.data.id },
          expectStatus: 201,
        })
      ).data;
    const first = await make('Сводка А', 2);
    const second = await make('Сводка Б', 5);
    const entryOf = async (token = owner) =>
      (await api('/categories/stock', { token, expectStatus: 200 })).data.find(
        (row) => row.categoryId === category.data.id,
      );
    const sell = (product, quantity) =>
      api('/sales', {
        token: cashier,
        method: 'POST',
        body: {
          id: uuid(),
          items: [{ productId: product.id, quantity, unitPrice: 1000, discount: 0 }],
          orderDiscount: 0,
          payments: [{ method: 'CASH', amount: 1000 * quantity }],
        },
        expectStatus: 201,
      });

    const start = await entryOf();
    check('сводка: 2 товара, 7 шт.', start?.productCount === 2 && start?.stockTotal === 7,
      JSON.stringify(start));
    check('кассир видит ту же сводку', (await entryOf(cashier))?.stockTotal === 7);

    await sell(second, 1);
    check('продажа уменьшает сумму', (await entryOf())?.stockTotal === 6);

    // Продали больше, чем числилось: в списке товар «нет в наличии», и в
    // сумме он — ноль, а не минус.
    await sell(first, 4);
    const oversold = await entryOf();
    check('остаток ниже нуля считается нулём', oversold?.stockTotal === 4, JSON.stringify(oversold));

    await api(`/products/${second.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
    const archived = await entryOf();
    check('архивный товар в сводку не входит',
      archived?.productCount === 1 && archived?.stockTotal === 0, JSON.stringify(archived));

    const rows = (await api('/categories/stock', { token: owner, expectStatus: 200 })).data;
    const known = (await api('/categories', { token: owner, expectStatus: 200 })).data;
    check('в сводке каждая категория и строка «без категории»',
      rows.length === known.length + 1 && rows.some((row) => row.categoryId === null));
    const listed = (await api('/products?limit=500', { token: owner, expectStatus: 200 })).data;
    if (listed.length < 500) {
      check('всего в сводке — столько же товаров и штук, сколько в каталоге',
        rows.reduce((sum, row) => sum + row.productCount, 0) === listed.length &&
          rows.reduce((sum, row) => sum + row.stockTotal, 0) ===
            listed.reduce((sum, item) => sum + Math.max(item.stock, 0), 0));
    }

    await api(`/products/${first.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
    await api(`/categories/${category.data.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
  }

  section('Нет в наличии');
  {
    const tag = Date.now().toString().slice(-6);
    const countOf = async (token = owner) =>
      (await api('/products/out-of-stock/count', { token, expectStatus: 200 })).data.count;
    const listOf = async (token = owner) =>
      (await api('/products?outOfStockOnly=true&limit=500', { token, expectStatus: 200 })).data;
    const make = async (name, stock) =>
      (
        await api('/products', {
          token: owner,
          method: 'POST',
          body: { nameRu: `${name} ${tag}`, price: 1000, averageCost: 400, stock },
          expectStatus: 201,
        })
      ).data;
    const stockOf = async (product) =>
      (await api(`/products/${product.id}`, { token: owner, expectStatus: 200 })).data.stock;

    const before = await countOf();
    const empty = await make('Нет в наличии А', 0);
    const some = await make('Нет в наличии Б', 3);
    check('товар с нулём попал в счётчик', (await countOf()) === before + 1);
    check('у кассира то же число', (await countOf(cashier)) === before + 1);

    const list = await listOf(cashier);
    check(
      'в списке только остаток ноль и меньше, без архива',
      list.every((item) => item.stock <= 0 && !item.archived) &&
        list.some((item) => item.id === empty.id) &&
        !list.some((item) => item.id === some.id),
    );
    check('кассиру — без закупочной цены', list.every((item) => item.averageCost === undefined));
    if (list.length < 500) check('список и счётчик сходятся', list.length === before + 1);

    // Продали больше, чем числилось: минус — тоже «нет в наличии».
    await api('/sales', {
      token: cashier,
      method: 'POST',
      body: {
        id: uuid(),
        items: [{ productId: some.id, quantity: 4, unitPrice: 1000, discount: 0 }],
        orderDiscount: 0,
        payments: [{ method: 'CASH', amount: 4000 }],
      },
      expectStatus: 201,
    });
    check('остаток в минусе — в разделе', (await listOf()).some((item) => item.id === some.id));
    check('счётчик это учёл', (await countOf()) === before + 2);

    // Приход прямо из раздела: кассир приходует две штуки — остаток 1.
    await api('/purchases', {
      token: cashier,
      method: 'POST',
      body: { items: [{ productId: some.id, quantity: 2, unitCost: 400 }] },
      expectStatus: 201,
    });
    check('после прихода остаток 1', (await stockOf(some)) === 1);
    check('пришедший товар ушёл из раздела', !(await listOf()).some((item) => item.id === some.id));

    await api('/purchases', {
      token: owner,
      method: 'POST',
      body: { items: [{ productId: empty.id, quantity: 1, unitCost: 400 }] },
      expectStatus: 201,
    });
    check('счётчик вернулся к прежнему', (await countOf()) === before);

    const archived = await make('Нет в наличии архив', 0);
    await api(`/products/${archived.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
    check('архивный товар не считается', (await countOf()) === before);

    for (const product of [empty, some]) {
      await api(`/products/${product.id}`, { token: owner, method: 'DELETE', expectStatus: 204 });
    }
  }

  section('Сокеты без закупочных цен');
  const { io } = await import('socket.io-client');
  const socket = io(BASE, { auth: { token: cashier }, transports: ['websocket'] });
  const upserted = new Promise((resolve) => {
    socket.on('product.upserted', resolve);
    setTimeout(() => resolve(null), 5000);
  });
  await new Promise((resolve) => {
    socket.on('connect', resolve);
    setTimeout(resolve, 5000);
  });
  check('кассир подключился к сокету', socket.connected);
  await api(`/products/${generatedProduct.id}`, {
    token: owner,
    method: 'PATCH',
    body: { minStock: 3 },
    expectStatus: 200,
  });
  const pushed = await upserted;
  check('событие о товаре пришло', Boolean(pushed));
  check('в событии нет закупочной цены', pushed !== null && !('averageCost' in pushed));
  socket.close();

  section('Закрытие смены');
  const currentShift = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  check('ожидаемая наличность посчитана', typeof currentShift.data.expectedCash === 'number', money(currentShift.data.expectedCash));
  check('оборот смены учтён', currentShift.data.salesTotal > 0, money(currentShift.data.salesTotal));

  const closed = await api('/shifts/close', {
    token: cashier,
    method: 'POST',
    body: { countedCash: currentShift.data.expectedCash, note: 'Расхождений нет' },
    expectStatus: 201,
  });
  check('смена закрыта', Boolean(closed.data.closedAt));
  check('расхождение равно нулю', closed.data.countedCash === closed.data.expectedCash);

  const afterClose = await api('/shifts/current', { token: cashier, expectStatus: 200 });
  check('открытых смен не осталось', afterClose.data === null || afterClose.data === '');

  await api('/shifts/close', {
    token: owner,
    method: 'POST',
    body: { countedCash: 0 },
  });

  console.log(`\n${'='.repeat(50)}`);
  console.log(`Пройдено: ${passed}   Провалено: ${failed}`);
  if (failures.length > 0) {
    console.log('\nПровалившиеся проверки:');
    for (const failure of failures) console.log(`  · ${failure}`);
  }
  console.log('='.repeat(50));

  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch((error) => {
  console.error('\nПроверка оборвалась:', error.message);
  process.exitCode = 1;
});
