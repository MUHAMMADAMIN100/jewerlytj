/**
 * Проверка боевого развёртывания.
 *
 * В отличие от smoke.mjs ничего не создаёт: боевая база принадлежит магазину,
 * и оставлять в ней тестовые товары, продажи и смены недопустимо — их потом
 * придётся вычищать вручную, а часть из них попадёт в отчёты о выручке.
 *
 * Проверяется то, что можно проверить чтением: доступность, вход, разделение
 * прав, заголовки безопасности и готовность к работе.
 *
 *   node scripts/check-production.mjs https://адрес логин пароль
 */

const BASE = (process.argv[2] ?? '').replace(/\/$/, '');
const LOGIN = process.argv[3];
const PASSWORD = process.argv[4];

if (!BASE || !LOGIN || !PASSWORD) {
  console.error('Использование: node scripts/check-production.mjs <адрес> <логин> <пароль>');
  process.exit(1);
}

let passed = 0;
let failed = 0;
const warnings = [];

function check(name, condition, details = '') {
  if (condition) {
    passed += 1;
    console.log(`  ok    ${name}`);
  } else {
    failed += 1;
    console.log(`  ОШИБКА ${name}${details ? ` — ${details}` : ''}`);
  }
}

function warn(name, details) {
  warnings.push(`${name}${details ? ` — ${details}` : ''}`);
  console.log(`  ВНИМАНИЕ ${name}${details ? ` — ${details}` : ''}`);
}

async function api(path, options = {}) {
  const response = await fetch(`${BASE}/api${path}`, {
    method: options.method ?? 'GET',
    headers: {
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers ?? {}),
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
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
  return { status: response.status, data, headers: response.headers };
}

console.log(`Проверка боевого развёртывания: ${BASE}\n`);

console.log('Доступность');
const started = Date.now();
const health = await api('/health');
check('сервис отвечает', health.status === 200, String(health.status));
check('база подключена', health.data?.status === 'ok');
const latency = Date.now() - started;
console.log(`  ··    отклик ${latency} мс`);
if (latency > 2000) warn('медленный отклик', `${latency} мс, возможно сервис «просыпался»`);

console.log('\nБезопасность');
check(
  'соединение зашифровано',
  BASE.startsWith('https://'),
  'без HTTPS камера в браузере не работает',
);
check(
  'тип содержимого не угадывается',
  health.headers.get('x-content-type-options') === 'nosniff',
);
check('встраивание в чужие страницы запрещено', Boolean(health.headers.get('x-frame-options')));

const noToken = await api('/products');
check('без токена данные закрыты', noToken.status === 401, String(noToken.status));

const badLogin = await api('/auth/login', {
  method: 'POST',
  body: { login: LOGIN, password: 'zavedomo-nevernyy-parol' },
});
check('неверный пароль отклонён', badLogin.status === 401, String(badLogin.status));

console.log('\nВход и права');
const session = await api('/auth/login', {
  method: 'POST',
  body: { login: LOGIN, password: PASSWORD },
});
check('владелец входит', session.status === 200, JSON.stringify(session.data).slice(0, 160));

if (session.status !== 200) {
  console.log('\nБез входа дальше проверять нечего.');
  process.exit(1);
}

const token = session.data.accessToken;
check('роль — владелец', session.data.user?.role === 'OWNER', session.data.user?.role);
check('выдан токен обновления', Boolean(session.data.refreshToken));

const me = await api('/auth/me', { token });
check('профиль читается', me.status === 200);
check('имя не побилось в кодировке', typeof me.data?.fullName === 'string' && me.data.fullName.length > 0, me.data?.fullName);

console.log('\nГотовность к работе');
const settings = await api('/settings', { token });
check('настройки магазина доступны', settings.status === 200);

if (settings.status === 200) {
  const store = settings.data;
  if (!store.storeAddress) warn('не заполнен адрес магазина', 'печатается в шапке чека');
  if (!store.storePhone) warn('не заполнен телефон магазина', 'печатается в шапке чека');
  console.log(`  ··    лимит скидки кассира: ${store.cashierMaxDiscountBasisPoints / 100} %`);
}

const users = await api('/users', { token });
check('список сотрудников доступен', users.status === 200);

if (users.status === 200) {
  const list = users.data;
  console.log(`  ··    сотрудников заведено: ${list.length}`);

  const owners = list.filter((user) => user.role === 'OWNER' && user.active);
  check('есть активный владелец', owners.length >= 1, String(owners.length));

  const cashiers = list.filter((user) => user.role === 'CASHIER' && user.active);
  if (cashiers.length === 0) {
    warn('нет ни одного кассира', 'заведите в настройках, если за кассой будет не владелец');
  }

  // Учётные записи из наполнения демо-данными в бою быть не должно.
  const demo = list.find((user) => user.login === 'admin' || user.login === 'kassir');
  check('демонстрационных учёток нет', !demo, demo?.login);
}

const products = await api('/products', { token });
check('каталог доступен', products.status === 200);
if (products.status === 200) {
  console.log(`  ··    товаров в каталоге: ${products.data.length}`);
  if (products.data.length === 0) {
    warn('каталог пуст', 'заведите товары или оприходуйте первую поставку');
  }
}

const shift = await api('/shifts/current', { token });
check('состояние смены читается', shift.status === 200);

// Справочник появляется миграцией: его отсутствие значит, что она не прошла.
const channels = await api('/payment-channels', { token });
check('способы безнала доступны', channels.status === 200, String(channels.status));
if (channels.status === 200) {
  const active = channels.data.filter((channel) => channel.active).map((channel) => channel.name);
  console.log(`  ··    на кассе: ${active.join(', ') || 'нет'}`);
  if (active.length === 0) warn('нет способов безнала', 'добавьте их в настройках');
}

// Готовые статьи расходов тоже кладёт миграция.
const expenseCategories = await api('/expense-categories', { token });
check('статьи расходов доступны', expenseCategories.status === 200, String(expenseCategories.status));
if (expenseCategories.status === 200) {
  const codes = expenseCategories.data.filter((row) => row.code).length;
  check('готовые статьи на месте', codes === 7, `${codes} из 7`);
}
const expenses = await api('/expenses', { token });
check('расходы читаются', expenses.status === 200, String(expenses.status));

console.log(`\n${'='.repeat(56)}`);
console.log(`Пройдено: ${passed}   Провалено: ${failed}   Предупреждений: ${warnings.length}`);
if (warnings.length > 0) {
  console.log('\nТребует внимания:');
  for (const item of warnings) console.log(`  · ${item}`);
}
console.log('='.repeat(56));

process.exitCode = failed === 0 ? 0 : 1;
