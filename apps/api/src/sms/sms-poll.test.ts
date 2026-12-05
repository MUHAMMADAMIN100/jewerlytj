import { describe, expect, it, vi } from 'vitest';
import { PayomError } from './payom.client';
import { SmsService } from './sms.service';

/** Сервис смс на заглушках: только то, что трогает опрос доставки. */
function serviceWith(request: ReturnType<typeof vi.fn>) {
  const prisma = {
    smsMessage: {
      findMany: vi
        .fn()
        .mockResolvedValue([
          { id: 'm1', providerId: 'p1', status: 'SENT', providerStatus: 'ACCEPTED' },
        ]),
      count: vi.fn().mockResolvedValue(1),
    },
  };
  const service = new SmsService(
    prisma as never,
    {} as never,
    { smsConfigured: () => true } as never,
    { request } as never,
    { get: () => undefined } as never,
  );
  return { service, prisma };
}

describe('опрос доставки смс', () => {
  it('payom не отдаёт список сообщений токену — опрос выключается и не повторяется', async () => {
    const request = vi.fn().mockRejectedValue(new PayomError('payom: Отказано в доступе.', 403));
    const { service, prisma } = serviceWith(request);

    await service.poll();
    await service.poll();

    expect(request).toHaveBeenCalledTimes(1);
    expect(prisma.smsMessage.count).not.toHaveBeenCalled();
    service.onModuleDestroy();
  });

  it('обрыв связи — опрос не выключается, попробует позже', async () => {
    const request = vi.fn().mockRejectedValue(new PayomError('payom не отвечает', 0));
    const { service } = serviceWith(request);

    await service.poll();
    await service.poll();

    expect(request).toHaveBeenCalledTimes(2);
    service.onModuleDestroy();
  });
});
