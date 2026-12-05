/**
 * Тестовая замена payom.tj: принимает смс, но никуда их не отправляет.
 *
 * Нужна, чтобы проверять смс-чеки без денег и без чужих телефонов. Сервер
 * запускается с переменными
 *   PAYOM_TOKEN=test-payom-token PAYOM_BASE_URL=http://127.0.0.1:3099
 *   PUBLIC_API_URL=http://127.0.0.1:3010
 * а эта замена — отдельно или из сквозной проверки:
 *   node scripts/payom-mock.mjs [3099]
 *
 * Ведёт себя, как настоящий payom с клиентским токеном: отдаёт баланс и
 * принимает смс, а список имён отправителя и список сообщений не отдаёт —
 * «Отказано в доступе». О доставке сообщает уведомлением на webhookUrl из
 * запроса. Одобрено только имя SOAT24; любое другое — «не одобрено».
 * Особые номера:
 *   +992000000000 — payom отклоняет смс сразу (422);
 *   +992111111111 — смс принято, но не доставлено (UNDELIVERABLE).
 * GET /__sent отдаёт всё принятое — для проверок.
 */
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

export const MOCK_TOKEN = 'test-payom-token';
export const MOCK_SENDER = 'SOAT24';

/** Через сколько payom «доставляет» смс и присылает уведомление. */
const DELIVERY_DELAY_MS = 300;

export function startPayomMock(port = 3099) {
  const messages = [];

  const server = createServer(async (request, response) => {
    const send = (status, data) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(data));
    };
    const forbidden = () =>
      send(403, { title: 'An error occurred', detail: 'Отказано в доступе.' });

    const url = new URL(request.url ?? '/', `http://127.0.0.1:${port}`);
    if (url.pathname === '/__sent') return send(200, messages);

    if (request.headers.authorization !== `Bearer ${MOCK_TOKEN}`) {
      return send(401, { code: 401, message: 'JWT Token not found' });
    }

    if (request.method === 'GET' && url.pathname === '/api/balance') {
      return send(200, { username: 'test', balance: '100.50', currency: 'TJS' });
    }

    // Клиентскому токену настоящий payom этого не отдаёт.
    if (request.method === 'GET' && url.pathname === '/api/sender_names') return forbidden();
    if (request.method === 'GET' && url.pathname === '/api/messages') return forbidden();

    if (request.method === 'POST' && url.pathname === '/api/message') {
      let body = '';
      for await (const chunk of request) body += chunk;
      const input = JSON.parse(body || '{}');
      if (input.senderName !== MOCK_SENDER) {
        return send(422, { detail: 'senderName: Имя отправителя не найдено или не одобрено' });
      }
      if (!/^\+992\d{9}$/.test(input.telephone ?? '')) {
        return send(422, { detail: 'telephone: Неверный номер телефона' });
      }
      if (input.telephone === '+992000000000') {
        return send(422, { detail: 'Номер не обслуживается' });
      }
      const message = {
        id: randomUUID(),
        telephone: input.telephone,
        text: input.text,
        senderName: input.senderName,
        type: input.type,
        webhookUrl: input.webhookUrl ?? null,
        deliveryStatus: 'ACCEPTED',
        createAt: new Date().toISOString(),
      };
      messages.unshift(message);

      // Доставка — уведомлением на адрес, который прислал сервер.
      if (input.webhookUrl) {
        setTimeout(() => {
          message.deliveryStatus =
            message.telephone === '+992111111111' ? 'UNDELIVERABLE' : 'DELIVERED';
          void fetch(input.webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              id: message.id,
              telephone: message.telephone,
              deliveryStatus: message.deliveryStatus,
            }),
          }).catch(() => {});
        }, DELIVERY_DELAY_MS);
      }
      return send(201, message);
    }

    return send(404, { detail: 'Not found' });
  });

  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, messages }));
  });
}

// Запуск отдельно: node scripts/payom-mock.mjs 3099
if (process.argv[1]?.endsWith('payom-mock.mjs')) {
  const port = Number(process.argv[2] ?? 3099);
  await startPayomMock(port);
  console.log(`Замена payom слушает http://127.0.0.1:${port}`);
}
