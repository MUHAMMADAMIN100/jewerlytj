import { z } from 'zod';
import { MAX_DIRAM } from './money.js';
import { normalizeTjPhone } from './sms.js';

/**
 * Схемы запросов, общие для сервера и клиента.
 *
 * Одна схема на оба конца означает, что форма на фронте не может отправить то,
 * что бэкенд отвергнет, — и наоборот. Расхождения контрактов ловятся
 * компилятором, а не в бою.
 */

/**
 * Русские тексты ошибок для правил, у которых нет своего сообщения.
 *
 * Сервер показывает `message` пользователю как есть, и английское «String must
 * contain at least 2 character(s)» на кассе недопустимо. Схема ставится при
 * загрузке модуля, поэтому действует одинаково на клиенте и на сервере.
 */
function characters(count: number | bigint): string {
  const n = Number(count);
  const last = n % 10;
  const lastTwo = n % 100;
  if (last === 1 && lastTwo !== 11) return `${n} символ`;
  if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return `${n} символа`;
  return `${n} символов`;
}

const russianErrorMap: z.ZodErrorMap = (issue, context) => {
  switch (issue.code) {
    case z.ZodIssueCode.invalid_type:
      return {
        message: issue.received === 'undefined' ? 'Заполните поле' : 'Некорректное значение',
      };
    case z.ZodIssueCode.too_small:
      if (issue.type === 'string') {
        return {
          message:
            Number(issue.minimum) === 1 ? 'Заполните поле' : `Минимум ${characters(issue.minimum)}`,
        };
      }
      if (issue.type === 'array') return { message: `Нужно хотя бы ${issue.minimum}` };
      return { message: `Значение не меньше ${issue.minimum}` };
    case z.ZodIssueCode.too_big:
      if (issue.type === 'string') return { message: `Максимум ${characters(issue.maximum)}` };
      if (issue.type === 'array') return { message: `Не больше ${issue.maximum}` };
      return { message: `Значение не больше ${issue.maximum}` };
    case z.ZodIssueCode.invalid_enum_value:
      return { message: 'Недопустимое значение' };
    case z.ZodIssueCode.invalid_string:
      return { message: 'Некорректный формат' };
    default:
      return {
        message: context.defaultError === 'Required' ? 'Заполните поле' : 'Некорректные данные',
      };
  }
};
z.setErrorMap(russianErrorMap);

/**
 * Флаг из строки адреса.
 *
 * `z.coerce.boolean()` превращает любую непустую строку в true, и запрос
 * `?includeArchived=false` вернул бы архив. Здесь истиной считаются только
 * «true» и «1».
 */
const queryFlag = z
  .union([z.boolean(), z.string()])
  .optional()
  .transform((value) => value === true || value === 'true' || value === '1');

const money = z
  .number()
  .int('Сумма должна быть целым числом дирамов')
  .min(0, 'Сумма не может быть отрицательной')
  .max(MAX_DIRAM, 'Слишком большая сумма');

const quantity = z
  .number()
  .int('Количество должно быть целым')
  .min(1, 'Количество должно быть больше нуля')
  .max(100_000, 'Слишком большое количество');

const uuid = z.string().uuid('Некорректный идентификатор');

export const loginSchema = z.object({
  login: z.string().trim().min(3, 'Минимум 3 символа').max(32, 'Максимум 32 символа'),
  password: z.string().min(6, 'Минимум 6 символов').max(128, 'Максимум 128 символов'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const pinLoginSchema = z.object({
  userId: uuid,
  pin: z.string().regex(/^\d{4}$/, 'PIN состоит из четырёх цифр'),
});
export type PinLoginInput = z.infer<typeof pinLoginSchema>;

export const setPinSchema = z.object({
  pin: z.string().regex(/^\d{4}$/, 'PIN состоит из четырёх цифр'),
});
export type SetPinInput = z.infer<typeof setPinSchema>;

export const refreshSchema = z.object({
  refreshToken: z.string().min(1),
});
export type RefreshInput = z.infer<typeof refreshSchema>;

export const createUserSchema = z.object({
  login: z
    .string()
    .trim()
    .min(3, 'Минимум 3 символа')
    .max(32, 'Максимум 32 символа')
    .regex(/^[a-zA-Z0-9._-]+$/, 'Только латиница, цифры, точка, дефис и подчёркивание'),
  fullName: z.string().trim().min(2, 'Укажите имя').max(120, 'Слишком длинное имя'),
  password: z.string().min(6, 'Минимум 6 символов').max(128),
  role: z.enum(['OWNER', 'CASHIER']),
});
export type CreateUserInput = z.infer<typeof createUserSchema>;

export const updateUserSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  password: z.string().min(6).max(128).optional(),
  role: z.enum(['OWNER', 'CASHIER']).optional(),
  active: z.boolean().optional(),
});
export type UpdateUserInput = z.infer<typeof updateUserSchema>;

export const categorySchema = z.object({
  nameRu: z.string().trim().min(1, 'Укажите название').max(80),
  /** Как и у товара, не требуется: категория называется одинаково. */
  nameTj: z.string().trim().max(80).optional(),
});
export type CategoryInput = z.infer<typeof categorySchema>;

export const createProductSchema = z.object({
  nameRu: z.string().trim().min(1, 'Укажите название').max(160),
  /**
   * Название на таджикском.
   *
   * Не требуется от клиента: товар называется одинаково на обоих языках, и
   * второе поле в форме только удлиняло её. Сервер подставит сюда основное
   * название. Колонка сохранена, потому что на неё ссылаются уже выписанные
   * чеки — в них лежит снимок названия на момент продажи.
   */
  nameTj: z.string().trim().max(160).optional(),
  /**
   * Пустая строка означает «сгенерировать внутренний код». Отличается от
   * отсутствия поля, которое трактуется так же, но приходит из другого места.
   */
  barcode: z
    .string()
    .trim()
    .max(32)
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  sku: z
    .string()
    .trim()
    .max(64)
    .optional()
    .transform((value) => (value === '' ? undefined : value)),
  categoryId: uuid.nullish(),
  price: money,
  averageCost: money.optional(),
  stock: z.number().int().min(0).max(1_000_000).optional(),
  minStock: z.number().int().min(0).max(100_000).optional(),
});
export type CreateProductInput = z.infer<typeof createProductSchema>;

export const updateProductSchema = createProductSchema.partial().extend({
  archived: z.boolean().optional(),
});
export type UpdateProductInput = z.infer<typeof updateProductSchema>;

export const adjustStockSchema = z.object({
  productId: uuid,
  /** Новый остаток, а не дельта: кассир считает товар, а не разницу. */
  newStock: z.number().int().min(0).max(1_000_000),
  reason: z.enum(['DAMAGE', 'LOSS', 'RECOUNT', 'OTHER']),
  note: z.string().trim().max(240).optional(),
});
export type AdjustStockInput = z.infer<typeof adjustStockSchema>;

export const createPurchaseSchema = z.object({
  supplier: z.string().trim().max(120).optional(),
  note: z.string().trim().max(240).optional(),
  items: z
    .array(
      z.object({
        productId: uuid,
        quantity,
        unitCost: money,
      }),
    )
    .min(1, 'Добавьте хотя бы одну позицию')
    .max(500, 'Слишком много позиций в одной накладной'),
});
export type CreatePurchaseInput = z.infer<typeof createPurchaseSchema>;

export const openShiftSchema = z.object({
  openingCash: money,
});
export type OpenShiftInput = z.infer<typeof openShiftSchema>;

export const closeShiftSchema = z.object({
  countedCash: money,
  note: z.string().trim().max(240).optional(),
});
export type CloseShiftInput = z.infer<typeof closeShiftSchema>;

/** Местная дата вида 2026-09-19. */
const localDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ожидается дата вида 2026-09-19');

/**
 * Кто берёт в долг. Имя и телефон обязательны: без телефона должника не
 * найти, а одного имени мало, чтобы отличить двух Фарходов.
 */
export const debtCustomerSchema = z.object({
  name: z.string().trim().min(2, 'Укажите имя клиента').max(120, 'Максимум 120 символов'),
  phone: z
    .string()
    .trim()
    .max(40, 'Слишком длинный номер')
    .refine((value) => /^[\d\s+()-]*$/.test(value), 'В телефоне только цифры, пробелы, +, ( ) и -')
    .refine((value) => {
      const digits = value.replace(/\D/g, '').length;
      return digits >= 7 && digits <= 15;
    }, 'Укажите телефон клиента'),
  /** Срок возврата. Необязателен. */
  dueDate: localDate.optional(),
  note: z.string().trim().max(240, 'Максимум 240 символов').optional(),
});
export type DebtCustomerInput = z.infer<typeof debtCustomerSchema>;

export const saleItemSchema = z.object({
  productId: uuid,
  quantity,
  /** Цена на момент продажи. Приходит с клиента и сверяется с базой. */
  unitPrice: money,
  /** Скидка на позицию целиком, не за единицу. */
  discount: money.default(0),
});

/**
 * Номер для смс-чека: мобильный Таджикистана. Приводится к виду
 * +992XXXXXXXXX — так его ждёт payom.
 */
export const tjPhoneSchema = z
  .string()
  .trim()
  .max(40, 'Слишком длинный номер')
  .transform((value, context) => {
    const phone = normalizeTjPhone(value);
    if (!phone) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Номер для смс: +992 и 9 цифр',
      });
      return z.NEVER;
    }
    return phone;
  });

/** Кому и на каком языке отправить смс-чек. */
export const smsTargetSchema = z.object({
  phone: tjPhoneSchema,
  lang: z.enum(['ru', 'tj']).default('ru'),
});
export type SmsTargetInput = z.infer<typeof smsTargetSchema>;

/** Оплата чека: общая для продажи на кассе и продажи заказа с сайта. */
const salePaymentFields = {
  payments: z
    .array(
      z
        .object({
          method: z.enum(['CASH', 'CASHLESS', 'DEBT']),
          /** Способ безнала из справочника. У наличных не указывается. */
          channelId: uuid.optional(),
          amount: money.min(1, 'Сумма оплаты должна быть больше нуля'),
        })
        .refine((payment) => payment.method !== 'CASHLESS' || payment.channelId !== undefined, {
          message: 'Выберите, куда пришли деньги',
          path: ['channelId'],
        })
        .refine((payment) => payment.method === 'CASHLESS' || payment.channelId === undefined, {
          message: 'Способ безнала указывается только у безнала',
          path: ['channelId'],
        }),
    )
    .min(1, 'Укажите способ оплаты')
    .max(3),
  /** Сколько наличных дал покупатель. Нужно только для расчёта сдачи. */
  cashReceived: money.optional(),
  /** Должник. Обязателен, если часть чека уходит в долг, и только тогда. */
  customer: debtCustomerSchema.optional(),
  /** Смс-чек покупателю. Необязателен: без телефона смс не уходит. */
  sms: smsTargetSchema.optional(),
};

interface PaymentRuleInput {
  payments: Array<{ method: string; channelId?: string }>;
  customer?: unknown;
}

/**
 * Правила оплаты, которым подчиняется и чек кассы, и продажа заказа.
 *
 * Тип результата указан явно: без него TypeScript выводит у refine выход
 * `any`, и тип чека на сервере молча терялся бы.
 */
function withPaymentRules<S extends z.ZodTypeAny>(
  schema: S,
): z.ZodEffects<z.ZodEffects<S, z.output<S>, z.input<S>>, z.output<S>, z.input<S>> {
  return schema
    .refine(
      (value) => {
        const sale = value as PaymentRuleInput;
        const keys = sale.payments.map((payment) => `${payment.method}:${payment.channelId ?? ''}`);
        return new Set(keys).size === keys.length;
      },
      { message: 'Один способ оплаты указан дважды', path: ['payments'] },
    )
    .refine(
      (value) => {
        const sale = value as PaymentRuleInput;
        return (
          sale.payments.some((payment) => payment.method === 'DEBT') ===
          (sale.customer !== undefined)
        );
      },
      { message: 'Для долга укажите имя и телефон клиента', path: ['customer'] },
    );
}

export const createSaleSchema = withPaymentRules(
  z.object({
    /**
     * Идентификатор придумывает клиент — он же ключ идемпотентности. Повторная
     * отправка после обрыва связи не создаёт второй чек.
     */
    id: uuid,
    items: z.array(saleItemSchema).min(1, 'Корзина пуста').max(200),
    /** Скидка на весь чек, поверх позиционных. */
    orderDiscount: money.default(0),
    ...salePaymentFields,
  }),
);
export type CreateSaleInput = z.infer<typeof createSaleSchema>;

/**
 * Продажа заказа с сайта. Товары и цены берутся из заказа на сервере, с
 * кассы приходит только оплата и идентификатор будущего чека.
 */
export const sellOrderSchema = withPaymentRules(
  z.object({
    /** Идентификатор чека: повтор после обрыва связи не продаст заказ дважды. */
    id: uuid,
    ...salePaymentFields,
  }),
);
export type SellOrderInput = z.infer<typeof sellOrderSchema>;

/** Позиция заказа: цену ставит сервер — из каталога или прежнюю. */
export const orderItemInputSchema = z.object({
  productId: uuid,
  quantity,
  /** Скидка на позицию целиком, не за единицу. */
  discount: money.default(0),
});

/** Заказ с сайта: кто, куда и что. */
export const orderInputSchema = z
  .object({
    customerName: z.string().trim().min(2, 'Укажите имя клиента').max(120, 'Максимум 120 символов'),
    customerPhone: debtCustomerSchema.shape.phone,
    address: z.string().trim().max(240, 'Максимум 240 символов').optional(),
    comment: z.string().trim().max(500, 'Максимум 500 символов').optional(),
    items: z
      .array(orderItemInputSchema)
      .min(1, 'Добавьте хотя бы один товар')
      .max(100, 'Слишком много позиций в одном заказе'),
  })
  .refine(
    (order) => new Set(order.items.map((item) => item.productId)).size === order.items.length,
    { message: 'Один товар добавлен дважды', path: ['items'] },
  );
export type OrderInput = z.infer<typeof orderInputSchema>;

/** Номер страницы из адреса: страницы считаются с первой. */
const pageNumber = z.coerce.number().int().min(1).max(100_000);
const pageSize = z.coerce.number().int().min(1).max(100);

/**
 * Страница списка. Без номера страницы список отдаётся по-старому, целиком:
 * так работают окна отчётов и старые вкладки, ещё не обновившие приложение.
 */
export const pageQuerySchema = z
  .object({
    page: pageNumber.optional(),
    pageSize: pageSize.default(10),
  })
  .passthrough()
  .transform(({ page, pageSize }) => (page ? { page, pageSize } : {}));
export type PageQuery = z.infer<typeof pageQuerySchema>;

export const orderQuerySchema = z.object({
  status: z.enum(['NEW', 'SOLD', 'CANCELED']).default('NEW'),
  search: z.string().trim().max(80).optional(),
  page: pageNumber.default(1),
  pageSize: pageSize.default(10),
});
export type OrderQuery = z.infer<typeof orderQuerySchema>;

/**
 * Новый расход магазина.
 *
 * «Из кассы» — наличными из ящика открытой смены того, кто записывает: такой
 * расход уменьшает «Должно быть в кассе». Дату задним числом ставит только
 * владелец и только не кассовому расходу; без даты — сегодня.
 */
export const expenseInputSchema = z.object({
  /** Придумывает клиент — повтор после обрыва связи не запишет расход дважды. */
  id: uuid,
  amount: money.min(1, 'Укажите сумму расхода'),
  categoryId: uuid,
  comment: z.string().trim().max(200).optional(),
  fromCash: z.boolean(),
  spentOn: localDate.optional(),
});
export type ExpenseInput = z.infer<typeof expenseInputSchema>;

/** Правка расхода владельцем. Источник денег не меняется: касса смены уже сверялась. */
export const expenseUpdateSchema = expenseInputSchema.omit({ id: true, fromCash: true });
export type ExpenseUpdateInput = z.infer<typeof expenseUpdateSchema>;

/** Список расходов: вкладка, необязательный период (обе даты или ни одной), страница. */
export const expenseQuerySchema = z
  .object({
    status: z.enum(['ACTIVE', 'DELETED']).default('ACTIVE'),
    from: localDate.optional(),
    to: localDate.optional(),
    page: pageNumber.default(1),
    pageSize: pageSize.default(10),
  })
  .refine((query) => (query.from === undefined) === (query.to === undefined), {
    message: 'Укажите обе даты периода',
  });
export type ExpenseQuery = z.infer<typeof expenseQuerySchema>;

/** Своя статья расходов владельца. */
export const expenseCategoryInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, 'Название статьи — хотя бы две буквы')
    .max(40, 'Название статьи — не длиннее 40 знаков'),
});
export type ExpenseCategoryInput = z.infer<typeof expenseCategoryInputSchema>;

/** Смс-чеки в настройках: включены ли и от какого имени. */
export const updateSmsSettingsSchema = z.object({
  enabled: z.boolean(),
  senderName: z.string().trim().min(1).max(40).nullable(),
});
export type UpdateSmsSettingsInput = z.infer<typeof updateSmsSettingsSchema>;

/** Пробная смс из настроек — владелец проверяет подключение на своём номере. */
export const smsTestSchema = smsTargetSchema;
export type SmsTestInput = z.infer<typeof smsTestSchema>;

export const createReturnSchema = z.object({
  id: uuid,
  saleId: uuid,
  items: z
    .array(
      z.object({
        saleItemId: uuid,
        quantity,
      }),
    )
    .min(1, 'Выберите товар для возврата')
    .max(200),
  reason: z.string().trim().max(240).optional(),
});
export type CreateReturnInput = z.infer<typeof createReturnSchema>;

/** Погашение долга: частями, наличными или на банк. */
export const repayDebtSchema = z
  .object({
    /** Придумывает клиент — повтор после обрыва связи не проведёт оплату дважды. */
    id: uuid,
    amount: money.min(1, 'Сумма должна быть больше нуля'),
    method: z.enum(['CASH', 'CASHLESS']),
    channelId: uuid.optional(),
  })
  .refine((input) => input.method === 'CASH' || input.channelId !== undefined, {
    message: 'Выберите, куда пришли деньги',
    path: ['channelId'],
  })
  .refine((input) => input.method === 'CASHLESS' || input.channelId === undefined, {
    message: 'Способ безнала указывается только у безнала',
    path: ['channelId'],
  });
export type RepayDebtInput = z.infer<typeof repayDebtSchema>;

export const debtQuerySchema = z.object({
  /** open — все неоплаченные, overdue — из них просроченные, paid — закрытые. */
  status: z.enum(['open', 'overdue', 'paid', 'all']).default('open'),
  search: z.string().trim().max(80).optional(),
  /** Страница по 10. Без неё — первые 300, как раньше. */
  page: z.coerce.number().int().min(1).max(100_000).optional(),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});
export type DebtQuery = z.infer<typeof debtQuerySchema>;

/** JPEG в base64 без префикса data:. Размер ограничен после сжатия на устройстве. */
function jpegBase64(maxBytes: number) {
  // «/9j/» — base64 от байтов FF D8 FF, с которых начинается любой JPEG:
  // сервер отдаёт фото как image/jpeg, и другое там оказаться не должно.
  return z
    .string()
    .min(100, 'Пустое фото')
    .max(Math.ceil((maxBytes * 4) / 3), 'Фото слишком большое')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Фото повреждено')
    .refine((value) => value.startsWith('/9j/'), 'Нужно фото в формате JPEG');
}

/** Сколько байт закодировано в строке base64. */
function base64Bytes(value: string): number {
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  return (value.length / 4) * 3 - padding;
}

/**
 * Отпечаток снимка — вектор float32 в base64, который считает модель в
 * браузере, и имя модели: отпечатки разных моделей не сравнимы.
 */
export const photoEmbeddingSchema = z.object({
  embedding: z
    .string()
    .max(8_192, 'Слишком длинный отпечаток')
    .regex(/^[A-Za-z0-9+/]+={0,2}$/, 'Отпечаток повреждён')
    // Каждое число — 4 байта: иначе касса не прочтёт вектор.
    .refine(
      (value) => value.length % 4 === 0 && base64Bytes(value) % 4 === 0,
      'Отпечаток повреждён',
    ),
  embeddingModel: z.string().trim().min(1).max(100),
});
export type PhotoEmbeddingInput = z.infer<typeof photoEmbeddingSchema>;

/**
 * Фото товара: снимок до 1024 px, копия до 320 px для списков и, если модель
 * успела загрузиться, отпечаток. Без отпечатка фото тоже примется — его
 * досчитает первая же касса, которая будет распознавать.
 */
export const productPhotoSchema = z
  .object({
    data: jpegBase64(1_500_000),
    thumb: jpegBase64(200_000),
  })
  .merge(photoEmbeddingSchema.partial());
export type ProductPhotoInput = z.infer<typeof productPhotoSchema>;

export const paymentChannelSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название').max(40, 'Максимум 40 символов'),
});
export type PaymentChannelInput = z.infer<typeof paymentChannelSchema>;

export const updatePaymentChannelSchema = z
  .object({
    name: paymentChannelSchema.shape.name.optional(),
    active: z.boolean().optional(),
  })
  .refine((input) => input.name !== undefined || input.active !== undefined, {
    message: 'Нечего менять',
  });
export type UpdatePaymentChannelInput = z.infer<typeof updatePaymentChannelSchema>;

export const updateSettingsSchema = z.object({
  storeName: z.string().trim().min(1, 'Укажите название магазина').max(80),
  storeAddress: z.string().trim().max(160),
  storePhone: z.string().trim().max(40),
  receiptFooter: z.string().trim().max(160),
  cashierMaxDiscountBasisPoints: z
    .number()
    .int()
    .min(0, 'Не может быть меньше нуля')
    .max(10_000, 'Не может быть больше 100 %'),
  lowStockThreshold: z.number().int().min(0).max(1000),
});
export type UpdateSettingsInput = z.infer<typeof updateSettingsSchema>;

export const productQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  /** Идентификатор категории или «none» — товары без категории. */
  categoryId: z.union([uuid, z.literal('none')]).optional(),
  includeArchived: queryFlag,
  lowStockOnly: queryFlag,
  /** Только товары, которых нет в наличии: остаток ноль или меньше. */
  outOfStockOnly: queryFlag,
  limit: z.coerce.number().int().min(1).max(500).default(200),
  offset: z.coerce.number().int().min(0).default(0),
});
export type ProductQuery = z.infer<typeof productQuerySchema>;

export const reportQuerySchema = z.object({
  /** Границы включительно, в формате YYYY-MM-DD по местному времени. */
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ожидается дата вида 2026-09-19'),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Ожидается дата вида 2026-09-19'),
});
export type ReportQuery = z.infer<typeof reportQuerySchema>;

/** Необязательный период для истории продаж: обе даты или ни одной. */
export const salesPeriodSchema = z
  .object({
    from: reportQuerySchema.shape.from.optional(),
    to: reportQuerySchema.shape.to.optional(),
  })
  .passthrough()
  .refine((query) => (query.from === undefined) === (query.to === undefined), {
    message: 'Укажите обе даты периода',
  })
  .transform(({ from, to }) => (from && to ? { from, to } : {}));
export type SalesPeriodQuery = z.infer<typeof salesPeriodSchema>;

/**
 * Отбор чеков по способу оплаты. Чек со смешанной оплатой попадает в каждый
 * свой способ; банк уточняет безнал.
 */
export const salesPaymentFilterSchema = z
  .object({
    method: z.enum(['CASH', 'CASHLESS', 'DEBT']).optional(),
    channelId: uuid.optional(),
  })
  .passthrough()
  .refine((query) => query.channelId === undefined || query.method === 'CASHLESS', {
    message: 'Банк выбирается только для безнала',
  })
  .transform(({ method, channelId }) => ({
    ...(method ? { method } : {}),
    ...(channelId ? { channelId } : {}),
  }));
export type SalesPaymentFilter = z.infer<typeof salesPaymentFilterSchema>;

export const labelRequestSchema = z.object({
  items: z
    .array(
      z.object({
        productId: uuid,
        copies: z.number().int().min(1).max(200),
      }),
    )
    .min(1)
    .max(200),
  /** a4 печатает сетку наклеек, thermal — одиночные этикетки 58×40 мм. */
  format: z.enum(['a4', 'thermal']).default('a4'),
  withPrice: z.boolean().default(true),
});
export type LabelRequestInput = z.infer<typeof labelRequestSchema>;
