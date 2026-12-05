import { describe, expect, it } from 'vitest';
import {
  createSaleSchema,
  debtCustomerSchema,
  expenseCategoryInputSchema,
  expenseInputSchema,
  expenseQuerySchema,
  expenseUpdateSchema,
  orderInputSchema,
  orderQuerySchema,
  pageQuerySchema,
  sellOrderSchema,
  smsTargetSchema,
  photoEmbeddingSchema,
  productPhotoSchema,
  productQuerySchema,
  repayDebtSchema,
  updateUserSchema,
} from './schemas.js';

const DC = '7b0c6d1e-0d1a-4c1e-9a1b-1d5c00000001';
const ALIF = '7b0c6d1e-0d1a-4c1e-9a1b-1d5c00000002';

function sale(payments: unknown[]) {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    items: [
      {
        productId: '22222222-2222-4222-8222-222222222222',
        quantity: 1,
        unitPrice: 10_000,
        discount: 0,
      },
    ],
    payments,
  };
}

describe('оплата чека', () => {
  it('принимает наличные без способа безнала', () => {
    expect(createSaleSchema.safeParse(sale([{ method: 'CASH', amount: 10_000 }])).success).toBe(
      true,
    );
  });

  it('принимает безнал с выбранным банком', () => {
    const result = createSaleSchema.safeParse(
      sale([{ method: 'CASHLESS', channelId: DC, amount: 10_000 }]),
    );
    expect(result.success).toBe(true);
  });

  it('не принимает безнал без банка', () => {
    const result = createSaleSchema.safeParse(sale([{ method: 'CASHLESS', amount: 10_000 }]));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Выберите, куда пришли деньги');
  });

  it('не принимает банк у наличных', () => {
    const result = createSaleSchema.safeParse(
      sale([{ method: 'CASH', channelId: DC, amount: 10_000 }]),
    );
    expect(result.success).toBe(false);
  });

  it('не принимает прежние «Карта» и «Перевод»', () => {
    expect(createSaleSchema.safeParse(sale([{ method: 'CARD', amount: 10_000 }])).success).toBe(
      false,
    );
  });

  it('принимает наличные плюс безнал и два разных банка', () => {
    expect(
      createSaleSchema.safeParse(
        sale([
          { method: 'CASH', amount: 2_000 },
          { method: 'CASHLESS', channelId: DC, amount: 8_000 },
        ]),
      ).success,
    ).toBe(true);
    expect(
      createSaleSchema.safeParse(
        sale([
          { method: 'CASHLESS', channelId: DC, amount: 2_000 },
          { method: 'CASHLESS', channelId: ALIF, amount: 8_000 },
        ]),
      ).success,
    ).toBe(true);
  });

  it('не принимает один и тот же банк дважды', () => {
    const result = createSaleSchema.safeParse(
      sale([
        { method: 'CASHLESS', channelId: DC, amount: 2_000 },
        { method: 'CASHLESS', channelId: DC, amount: 8_000 },
      ]),
    );
    expect(result.success).toBe(false);
  });
});

describe('флаги в адресе запроса', () => {
  it('«false» не превращается в истину', () => {
    const query = productQuerySchema.parse({ includeArchived: 'false', lowStockOnly: 'false' });
    expect(query.includeArchived).toBe(false);
    expect(query.lowStockOnly).toBe(false);
  });

  it('«true» и «1» включают флаг', () => {
    expect(productQuerySchema.parse({ includeArchived: 'true' }).includeArchived).toBe(true);
    expect(productQuerySchema.parse({ lowStockOnly: '1' }).lowStockOnly).toBe(true);
  });

  it('без флага — выключен', () => {
    expect(productQuerySchema.parse({}).includeArchived).toBe(false);
  });
});

describe('тексты ошибок по-русски', () => {
  function firstMessage(input: unknown): string | undefined {
    const result = updateUserSchema.safeParse(input);
    return result.success ? undefined : result.error.issues[0]?.message;
  }

  it('минимальная длина с верным падежом', () => {
    expect(firstMessage({ fullName: 'Я' })).toBe('Минимум 2 символа');
    expect(firstMessage({ password: '123' })).toBe('Минимум 6 символов');
  });

  it('неверный тип', () => {
    expect(firstMessage({ active: 'да' })).toBe('Некорректное значение');
  });

  it('недопустимая роль', () => {
    expect(firstMessage({ role: 'ADMIN' })).toBe('Недопустимое значение');
  });
});

describe('продажа в долг', () => {
  const customer = { name: 'Фарход Каримов', phone: '+992 90 123-45-67' };

  it('принимает долг с предоплатой и клиентом', () => {
    const result = createSaleSchema.safeParse({
      ...sale([
        { method: 'CASH', amount: 3_000 },
        { method: 'DEBT', amount: 7_000 },
      ]),
      customer,
    });
    expect(result.success).toBe(true);
  });

  it('не принимает долг без клиента', () => {
    const result = createSaleSchema.safeParse(sale([{ method: 'DEBT', amount: 10_000 }]));
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('Для долга укажите имя и телефон клиента');
  });

  it('не принимает клиента, если в долг ничего не взято', () => {
    const result = createSaleSchema.safeParse({
      ...sale([{ method: 'CASH', amount: 10_000 }]),
      customer,
    });
    expect(result.success).toBe(false);
  });

  it('не принимает банк у долга', () => {
    const result = createSaleSchema.safeParse({
      ...sale([{ method: 'DEBT', channelId: ALIF, amount: 10_000 }]),
      customer,
    });
    expect(result.success).toBe(false);
  });

  it('требует телефон из цифр', () => {
    for (const phone of ['12', 'позвонить', '']) {
      const result = debtCustomerSchema.safeParse({ name: 'Фарход', phone });
      expect(result.success).toBe(false);
    }
    expect(debtCustomerSchema.safeParse({ name: 'Фарход', phone: '935551122' }).success).toBe(true);
  });
});

describe('погашение долга', () => {
  const id = '33333333-3333-4333-8333-333333333333';

  it('наличными — без банка, безналом — с банком', () => {
    expect(repayDebtSchema.safeParse({ id, amount: 500, method: 'CASH' }).success).toBe(true);
    expect(
      repayDebtSchema.safeParse({ id, amount: 500, method: 'CASHLESS', channelId: DC }).success,
    ).toBe(true);
    expect(repayDebtSchema.safeParse({ id, amount: 500, method: 'CASHLESS' }).success).toBe(false);
    expect(
      repayDebtSchema.safeParse({ id, amount: 500, method: 'CASH', channelId: DC }).success,
    ).toBe(false);
  });

  it('не принимает ноль', () => {
    expect(repayDebtSchema.safeParse({ id, amount: 0, method: 'CASH' }).success).toBe(false);
  });
});

describe('фото товара', () => {
  // Настоящий JPEG начинается байтами FF D8 FF; остальное — наполнитель.
  const jpeg = (bytes: number) =>
    Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes - 4, 7)]).toString(
      'base64',
    );
  const vector = (floats: number) =>
    Buffer.from(new Float32Array(floats).buffer).toString('base64');

  it('принимает снимок, копию и отпечаток модели', () => {
    const photo = { data: jpeg(50_000), thumb: jpeg(5_000) };
    expect(productPhotoSchema.safeParse(photo).success).toBe(true);
    expect(
      productPhotoSchema.safeParse({
        ...photo,
        embedding: vector(384),
        embeddingModel: 'dinov2-small-q8',
      }).success,
    ).toBe(true);
  });

  it('не принимает не-JPEG и слишком большой снимок', () => {
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)]).toString(
      'base64',
    );
    const notJpeg = productPhotoSchema.safeParse({
      data: png,
      thumb: jpeg(5_000),
    });
    expect(notJpeg.success).toBe(false);
    expect(notJpeg.error?.issues[0]?.message).toBe('Нужно фото в формате JPEG');
    expect(
      productPhotoSchema.safeParse({
        data: jpeg(1_600_000),
        thumb: jpeg(5_000),
      }).success,
    ).toBe(false);
    expect(productPhotoSchema.safeParse({ data: jpeg(50_000), thumb: jpeg(250_000) }).success).toBe(
      false,
    );
  });

  it('отпечаток — целое число float32', () => {
    expect(
      photoEmbeddingSchema.safeParse({
        embedding: vector(384),
        embeddingModel: 'm',
      }).success,
    ).toBe(true);
    // 6 байт — полтора числа: касса такой вектор не прочтёт.
    const broken = Buffer.alloc(6, 1).toString('base64');
    expect(photoEmbeddingSchema.safeParse({ embedding: broken, embeddingModel: 'm' }).success).toBe(
      false,
    );
    expect(
      photoEmbeddingSchema.safeParse({
        embedding: vector(384),
        embeddingModel: ' ',
      }).success,
    ).toBe(false);
  });
});

describe('смс-чек в продаже', () => {
  it('номер приводится к виду +992…, язык по умолчанию русский', () => {
    const parsed = createSaleSchema.parse({
      ...sale([{ method: 'CASH', amount: 10_000 }]),
      sms: { phone: '90 123 45 67' },
    });
    expect(parsed.sms).toEqual({ phone: '+992901234567', lang: 'ru' });
  });

  it('чужой или короткий номер не принимается', () => {
    expect(smsTargetSchema.safeParse({ phone: '+7 912 345 67 89', lang: 'ru' }).success).toBe(
      false,
    );
    expect(smsTargetSchema.safeParse({ phone: '12345', lang: 'tj' }).success).toBe(false);
    const result = smsTargetSchema.safeParse({ phone: '12', lang: 'ru' });
    expect(result.success ? '' : result.error.issues[0]?.message).toBe(
      'Номер для смс: +992 и 9 цифр',
    );
  });
});

describe('продажа заказа с сайта', () => {
  const id = '33333333-3333-4333-8333-333333333333';

  it('те же правила оплаты, что у кассы', () => {
    expect(
      sellOrderSchema.safeParse({ id, payments: [{ method: 'CASH', amount: 100 }] }).success,
    ).toBe(true);
    // Безнал без банка.
    expect(
      sellOrderSchema.safeParse({ id, payments: [{ method: 'CASHLESS', amount: 100 }] }).success,
    ).toBe(false);
    // Долг без должника.
    expect(
      sellOrderSchema.safeParse({ id, payments: [{ method: 'DEBT', amount: 100 }] }).success,
    ).toBe(false);
    // Один способ дважды.
    expect(
      sellOrderSchema.safeParse({
        id,
        payments: [
          { method: 'CASH', amount: 50 },
          { method: 'CASH', amount: 50 },
        ],
      }).success,
    ).toBe(false);
  });
});

describe('заказ с сайта', () => {
  const product = '44444444-4444-4444-8444-444444444444';
  const base = {
    customerName: 'Фарход',
    customerPhone: '+992 90 123 45 67',
    items: [{ productId: product, quantity: 1 }],
  };

  it('имя, телефон и хотя бы один товар', () => {
    const parsed = orderInputSchema.parse(base);
    expect(parsed.items[0]?.discount).toBe(0);
    expect(orderInputSchema.safeParse({ ...base, items: [] }).success).toBe(false);
    expect(orderInputSchema.safeParse({ ...base, customerName: 'Ф' }).success).toBe(false);
    expect(orderInputSchema.safeParse({ ...base, customerPhone: '12' }).success).toBe(false);
  });

  it('один товар двумя строками не принимается', () => {
    expect(
      orderInputSchema.safeParse({
        ...base,
        items: [
          { productId: product, quantity: 1 },
          { productId: product, quantity: 2 },
        ],
      }).success,
    ).toBe(false);
  });

  it('вкладка и страница по умолчанию', () => {
    expect(orderQuerySchema.parse({})).toEqual({ status: 'NEW', page: 1, pageSize: 10 });
    expect(orderQuerySchema.parse({ status: 'SOLD', page: '3' })).toMatchObject({
      status: 'SOLD',
      page: 3,
    });
  });
});

describe('страницы списка', () => {
  it('без номера страницы — список целиком, как раньше', () => {
    expect(pageQuerySchema.parse({ search: '5' })).toEqual({});
  });

  it('с номером — страница по 10', () => {
    expect(pageQuerySchema.parse({ page: '2' })).toEqual({ page: 2, pageSize: 10 });
    expect(pageQuerySchema.safeParse({ page: '0' }).success).toBe(false);
  });
});

describe('расходы', () => {
  const ID = '22222222-2222-4222-8222-222222222222';
  const RENT = '33333333-3333-4333-8333-333333333333';
  const base = { id: ID, categoryId: RENT, fromCash: false };

  it('сумма обязательна и больше нуля', () => {
    expect(expenseInputSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(
      expenseInputSchema.parse({ ...base, amount: 50_000, comment: ' за октябрь ' }),
    ).toEqual({ ...base, amount: 50_000, comment: 'за октябрь' });
  });

  it('ключ записи придумывает клиент: без него расход не принимается', () => {
    const { id: _id, ...withoutId } = base;
    expect(expenseInputSchema.safeParse({ ...withoutId, amount: 100 }).success).toBe(false);
  });

  it('дата — местная, вида 2026-10-02', () => {
    expect(
      expenseInputSchema.safeParse({ ...base, amount: 100, spentOn: '02.10.2026' }).success,
    ).toBe(false);
    expect(
      expenseInputSchema.parse({ ...base, amount: 100, spentOn: '2026-10-02' }).spentOn,
    ).toBe('2026-10-02');
  });

  it('правка не меняет источник денег и ключ записи', () => {
    const update = expenseUpdateSchema.parse({ ...base, amount: 100, fromCash: true });
    expect(update).not.toHaveProperty('fromCash');
    expect(update).not.toHaveProperty('id');
  });

  it('список: вкладка по умолчанию, период — обе даты или ни одной', () => {
    expect(expenseQuerySchema.parse({})).toEqual({ status: 'ACTIVE', page: 1, pageSize: 10 });
    expect(expenseQuerySchema.safeParse({ from: '2026-10-01' }).success).toBe(false);
    const period = { from: '2026-10-01', to: '2026-10-02' };
    expect(expenseQuerySchema.parse({ status: 'DELETED', ...period, page: '2' })).toEqual({
      status: 'DELETED',
      ...period,
      page: 2,
      pageSize: 10,
    });
  });

  it('своя статья — от двух букв', () => {
    expect(expenseCategoryInputSchema.safeParse({ name: ' А ' }).success).toBe(false);
    expect(expenseCategoryInputSchema.parse({ name: '  Охрана ' })).toEqual({ name: 'Охрана' });
  });
});
