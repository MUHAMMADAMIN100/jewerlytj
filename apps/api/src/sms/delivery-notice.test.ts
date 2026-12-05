import { describe, expect, it } from 'vitest';
import { parseDeliveryNotice } from './sms.service';

describe('parseDeliveryNotice — уведомление payom о доставке', () => {
  it('сообщение в том же виде, что в ответе на отправку', () => {
    expect(parseDeliveryNotice({ id: 'a1', deliveryStatus: 'DELIVERED' })).toEqual({
      id: 'a1',
      status: 'DELIVERED',
    });
  });

  it('вложенное сообщение со ссылкой вместо идентификатора', () => {
    expect(
      parseDeliveryNotice({
        message: { '@id': '/api/messages/b2', deliveryStatus: 'UNDELIVERABLE' },
      }),
    ).toEqual({ id: 'b2', status: 'UNDELIVERABLE' });
  });

  it('другие имена полей и статус в нижнем регистре', () => {
    expect(parseDeliveryNotice({ messageId: 'c3', status: 'delivered' })).toEqual({
      id: 'c3',
      status: 'DELIVERED',
    });
    expect(parseDeliveryNotice({ data: { message_id: 'd4', delivery_status: 'EXPIRED' } })).toEqual(
      {
        id: 'd4',
        status: 'EXPIRED',
      },
    );
  });

  it('без идентификатора смс — не разбирается', () => {
    expect(parseDeliveryNotice({ status: 'DELIVERED' })).toBeNull();
    expect(parseDeliveryNotice('DELIVERED')).toBeNull();
    expect(parseDeliveryNotice(null)).toBeNull();
  });
});
