import type { Diram } from './money.js';

/** Роль определяет, видит ли пользователь закупочные цены и прибыль. */
export const UserRole = {
  OWNER: 'OWNER',
  CASHIER: 'CASHIER',
} as const;
export type UserRole = (typeof UserRole)[keyof typeof UserRole];

/**
 * Способ оплаты: наличные или безнал. Какой именно безнал — карта какого
 * банка, кошелёк — задаёт способ из справочника ({@link PaymentChannelDto}).
 * Один чек может сочетать наличные и безнал.
 */
export const PaymentMethod = {
  CASH: 'CASH',
  CASHLESS: 'CASHLESS',
  /** Часть чека, которую покупатель остался должен. Денег не приносит. */
  DEBT: 'DEBT',
} as const;
export type PaymentMethod = (typeof PaymentMethod)[keyof typeof PaymentMethod];

/** Причина изменения остатка. */
export const StockMovementKind = {
  PURCHASE: 'PURCHASE',
  SALE: 'SALE',
  RETURN: 'RETURN',
  ADJUSTMENT: 'ADJUSTMENT',
  /** Товар вернулся на склад: владелец удалил чек. */
  CANCEL: 'CANCEL',
  /** Товар забронирован заказом с сайта. */
  ORDER_RESERVE: 'ORDER_RESERVE',
  /** Бронь снята: заказ изменён, удалён или продан. */
  ORDER_RELEASE: 'ORDER_RELEASE',
} as const;
export type StockMovementKind = (typeof StockMovementKind)[keyof typeof StockMovementKind];

/** Основание ручной корректировки остатка. */
export const AdjustmentReason = {
  DAMAGE: 'DAMAGE',
  LOSS: 'LOSS',
  RECOUNT: 'RECOUNT',
  OTHER: 'OTHER',
} as const;
export type AdjustmentReason = (typeof AdjustmentReason)[keyof typeof AdjustmentReason];

/** Скидка задаётся либо процентом, либо суммой. */
export const DiscountType = {
  PERCENT: 'PERCENT',
  AMOUNT: 'AMOUNT',
} as const;
export type DiscountType = (typeof DiscountType)[keyof typeof DiscountType];

/** Язык интерфейса. */
export const Language = {
  RU: 'ru',
  TJ: 'tj',
} as const;
export type Language = (typeof Language)[keyof typeof Language];

export interface UserDto {
  id: string;
  login: string;
  fullName: string;
  role: UserRole;
  active: boolean;
  hasPin: boolean;
  createdAt: string;
}

export interface CategoryDto {
  id: string;
  nameRu: string;
  nameTj: string;
  productCount?: number;
}

/**
 * Сколько в категории товаров и сколько их штук осталось на складе. Архив не
 * считается — как и в productCount.
 */
export interface CategoryStockDto {
  /** null — товары без категории. */
  categoryId: string | null;
  productCount: number;
  stockTotal: number;
}

/** Сколько товаров нет в наличии (остаток ноль или меньше, без архива). */
export interface OutOfStockCountDto {
  count: number;
}

export interface ProductDto {
  id: string;
  nameRu: string;
  nameTj: string;
  barcode: string;
  barcodeGenerated: boolean;
  sku: string | null;
  categoryId: string | null;
  categoryNameRu: string | null;
  categoryNameTj: string | null;
  price: Diram;
  /**
   * Средняя закупочная цена. Кассиру не отдаётся — в ответе для роли CASHIER
   * поле отсутствует, а не обнуляется, чтобы отличить «нет доступа» от «ноль».
   */
  averageCost?: Diram;
  stock: number;
  minStock: number;
  archived: boolean;
  /** Фото по порядку добавления; первое — обложка в списках. */
  photoIds: string[];
  updatedAt: string;
}

/**
 * Фото товаров в продаже с отпечатками — по ним касса ищет товар на снимке.
 * embedding — base64 от float32; null, если отпечаток ещё не посчитан.
 */
export interface PhotoIndexEntry {
  photoId: string;
  productId: string;
  embedding: string | null;
  embeddingModel: string | null;
}

export interface StockMovementDto {
  id: string;
  productId: string;
  productNameRu: string;
  kind: StockMovementKind;
  quantityDelta: number;
  unitCost: Diram | null;
  reason: string | null;
  referenceId: string | null;
  stockAfter: number;
  createdAt: string;
  userName: string | null;
}

export interface SaleItemDto {
  id: string;
  productId: string;
  /** Снимок названия на момент продажи: переименование товара не меняет чек. */
  nameRu: string;
  nameTj: string;
  barcode: string;
  unitPrice: Diram;
  /** Себестоимость единицы на момент продажи. Только владельцу. */
  unitCost?: Diram;
  quantity: number;
  /** Скидка на позицию плюс доля скидки на чек. */
  discount: Diram;
  total: Diram;
  returnedQuantity: number;
}

export interface PaymentDto {
  method: PaymentMethod;
  amount: Diram;
  /** Способ безнала. У наличных null. */
  channelId: string | null;
  /** Название способа на момент продажи. */
  channelName: string | null;
}

/** Безналичный способ оплаты из справочника владельца: «Карта DC», «Alif». */
export interface PaymentChannelDto {
  id: string;
  name: string;
  /** Скрытый способ не показывается на кассе, но остаётся в старых чеках. */
  active: boolean;
  sortOrder: number;
  /** Были ли по нему продажи. Такой способ нельзя удалить, только скрыть. */
  used: boolean;
}

/** Деньги по способам оплаты — для смены и отчётов. */
export interface PaymentBreakdown {
  cash: Diram;
  /** Сколько чеков оплачено наличными (полностью или частично). */
  cashCount: number;
  /** Весь безнал вместе. */
  cashless: Diram;
  /** Безнал по способам, в порядке справочника. count — число чеков. */
  byChannel: Array<{ channelId: string; name: string; amount: Diram; count: number }>;
  /** Отдано в долг: часть чеков, за которую денег пока нет. */
  debt: Diram;
  debtCount: number;
}

export interface SaleDto {
  id: string;
  number: number;
  shiftId: string;
  cashierId: string;
  cashierName: string;
  items: SaleItemDto[];
  payments: PaymentDto[];
  subtotal: Diram;
  discount: Diram;
  total: Diram;
  /** Сколько дали наличными; нужно, чтобы показать сдачу в чеке. */
  cashReceived: Diram | null;
  changeGiven: Diram | null;
  profit?: Diram;
  returnedTotal: Diram;
  /** Долг по чеку, если часть суммы взята в долг. */
  debt: SaleDebtInfo | null;
  createdAt: string;
  /** Чек удалён владельцем: в итоги не входит, товар вернулся на склад. */
  canceledAt: string | null;
  canceledByName: string | null;
  /**
   * Почему чек нельзя удалить: по нему уже был возврат или погашение долга —
   * деньги по нему уже двигались. null — удалить можно (или уже удалён).
   */
  cancelBlock: SaleCancelBlock | null;
  /** Заказ с сайта, проданный этим чеком. У обычной продажи — null. */
  orderId: string | null;
  orderNumber: number | null;
  /**
   * Фото для строки в списках: самый дорогой товар чека, у которого есть
   * фото. null — фото нет ни у одного, показывается значок чека.
   */
  coverPhotoId: string | null;
  /** Смс-чек покупателю, если кассир вписал телефон. */
  sms: SaleSmsInfo | null;
}

export type SaleCancelBlock = 'RETURNED' | 'DEBT_REPAID';

/**
 * Судьба смс-чека: ждёт отправки, принят payom (в пути), дошёл, не дошёл.
 */
export type SmsStatus = 'QUEUED' | 'SENT' | 'DELIVERED' | 'FAILED';

/** Смс-чек в самом чеке: куда ушёл и дошёл ли. */
export interface SaleSmsInfo {
  /** +992XXXXXXXXX */
  phone: string;
  status: SmsStatus;
  /** Почему не ушло — по-русски, для кассира. */
  error: string | null;
}

/** Смс в журнале настроек. */
export interface SmsMessageDto {
  id: string;
  phone: string;
  text: string;
  status: SmsStatus;
  error: string | null;
  saleNumber: number | null;
  createdAt: string;
}

/**
 * Подключение payom для раздела настроек «СМС». Баланс и имена отправителей
 * берутся у payom в момент запроса; если он не пускает — видно почему.
 */
export interface SmsStatusDto {
  /** Задан ли токен на сервере. */
  configured: boolean;
  /** Ответил ли payom на запрос с этим токеном. */
  reachable: boolean;
  /** Почему payom не ответил: белый список IP, неверный токен, нет связи. */
  error: string | null;
  balance: string | null;
  currency: string | null;
  /** Одобренные имена отправителя — из них выбирается одно. */
  senderNames: string[];
  /**
   * Отдал ли payom список имён. Клиентскому токену он его не отдаёт — тогда
   * имя отправителя вписывается руками, точно как в payom.
   */
  senderNamesAvailable: boolean;
  enabled: boolean;
  senderName: string | null;
  /** Последние смс: кому, что и дошло ли. */
  recent: SmsMessageDto[];
}

/** Страница списка: строки и сколько их всего под теми же условиями. */
export interface Paged<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Заказ с сайта: новый ждёт продажи, проданный стал чеком, удалённый — в истории. */
export type OrderStatus = 'NEW' | 'SOLD' | 'CANCELED';

export interface OrderItemDto {
  id: string;
  productId: string;
  /** Снимок названия на момент добавления в заказ. */
  nameRu: string;
  nameTj: string;
  barcode: string;
  /** Цена, обещанная клиенту: переоценка в каталоге заказ не меняет. */
  unitPrice: Diram;
  quantity: number;
  /** Скидка на позицию целиком. */
  discount: Diram;
  total: Diram;
  /** Остаток на складе сейчас — уже без брони этого заказа. */
  stock: number;
}

export interface OrderDto {
  id: string;
  number: number;
  status: OrderStatus;
  customerName: string;
  customerPhone: string;
  address: string | null;
  comment: string | null;
  items: OrderItemDto[];
  subtotal: Diram;
  discount: Diram;
  total: Diram;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  soldAt: string | null;
  /** Действующий чек проданного заказа. */
  sale: { id: string; number: number } | null;
  canceledAt: string | null;
  canceledByName: string | null;
  /** Фото для строки: самый дорогой товар заказа, у которого есть фото. */
  coverPhotoId: string | null;
}

/** Страница заказов и сколько их на каждой вкладке. */
export interface OrderListDto extends Paged<OrderDto> {
  counts: Record<OrderStatus, number>;
}

/**
 * Коды готовых статей расходов. Их названия переводятся по коду; свою статью
 * владелец пишет одним названием, и кода у неё нет.
 */
export const EXPENSE_CATEGORY_CODES = [
  'RENT',
  'SALARY',
  'UTILITIES',
  'DELIVERY',
  'ADS',
  'HOUSEHOLD',
  'OTHER',
] as const;
export type ExpenseCategoryCode = (typeof EXPENSE_CATEGORY_CODES)[number];

export interface ExpenseCategoryDto {
  id: string;
  /** null — своя статья владельца. */
  code: ExpenseCategoryCode | null;
  name: string;
}

/** Вкладки расходов: действующие и удалённые владельцем. */
export type ExpenseStatus = 'ACTIVE' | 'DELETED';

export interface ExpenseDto {
  id: string;
  number: number;
  amount: Diram;
  category: ExpenseCategoryDto;
  comment: string | null;
  /** Местная дата расхода вида 2026-10-02 — не обязательно день записи. */
  spentOn: string;
  /** Выдан наличными из кассы этой смены; null — не из кассы. */
  shiftId: string | null;
  shiftNumber: number | null;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
  deletedByName: string | null;
}

export interface ExpenseListDto extends Paged<ExpenseDto> {
  /** Сумма всех расходов вкладки за период, а не только страницы. */
  sum: Diram;
  counts: Record<ExpenseStatus, number>;
}

/** Расходы за период в отчёте: всего и по статьям. */
export interface ExpenseSummary {
  total: Diram;
  count: number;
  byCategory: Array<{
    categoryId: string;
    code: ExpenseCategoryCode | null;
    name: string;
    amount: Diram;
    count: number;
  }>;
}

/** Итог отобранных чеков в истории продаж. */
export interface SalesSummaryDto {
  count: number;
  total: Diram;
}

/** Кто и до какого числа должен по чеку — для чека и истории продаж. */
export interface SaleDebtInfo {
  id: string;
  customerName: string;
  customerPhone: string;
  dueDate: string | null;
}

export interface ReturnItemDto {
  id: string;
  saleItemId: string;
  productId: string;
  nameRu: string;
  quantity: number;
  amount: Diram;
}

export interface ReturnDto {
  id: string;
  number: number;
  saleId: string;
  saleNumber: number;
  shiftId: string;
  cashierId: string;
  cashierName: string;
  items: ReturnItemDto[];
  total: Diram;
  /**
   * Часть суммы, которая погасила долг по чеку. Наличными выдаётся только
   * total − debtWrittenOff: за товар, взятый в долг, деньги не возвращают.
   */
  debtWrittenOff: Diram;
  reason: string | null;
  createdAt: string;
}

export interface ShiftDto {
  id: string;
  number: number;
  cashierId: string;
  cashierName: string;
  openedAt: string;
  closedAt: string | null;
  openingCash: Diram;
  countedCash: Diram | null;
  /** Наличные, которые должны быть в ящике: остаток на начало плюс оборот. */
  expectedCash: Diram;
  salesTotal: Diram;
  salesCount: number;
  returnsTotal: Diram;
  cashTotal: Diram;
  cashlessTotal: Diram;
  cashlessByChannel: PaymentBreakdown['byChannel'];
  discountTotal: Diram;
  /** Отдано в долг в этой смене. */
  debtIssued: Diram;
  /** Погашения долгов, принятые в этой смене. Наличные уже в expectedCash. */
  debtRepaidCash: Diram;
  debtRepaidCashless: Diram;
  debtRepaidCount: number;
  /** Погашения безналом по банкам — вечером сверяются с выпиской. */
  debtRepaidByChannel: Array<{ channelId: string; name: string; amount: Diram }>;
  /**
   * Часть возвратов, которая ушла на погашение долга, а не выдана из ящика.
   * Наличными выдано returnsTotal − returnsDebtWrittenOff.
   */
  returnsDebtWrittenOff: Diram;
  /** Расходы, выданные наличными из ящика этой смены. Уже вычтены из expectedCash. */
  expensesCash: Diram;
  expensesCashCount: number;
  profit?: Diram;
  note: string | null;
}

/**
 * Состояние долга. Просроченный — открытый, у которого срок возврата
 * позади; считается на сервере по местной дате.
 */
export type DebtStatus = 'OPEN' | 'OVERDUE' | 'PAID' | 'CANCELED';

export interface DebtPaymentDto {
  id: string;
  amount: Diram;
  method: 'CASH' | 'CASHLESS';
  channelName: string | null;
  cashierName: string;
  createdAt: string;
}

export interface DebtDto {
  id: string;
  saleId: string;
  saleNumber: number;
  customerName: string;
  customerPhone: string;
  note: string | null;
  /** Срок возврата, местная дата YYYY-MM-DD. */
  dueDate: string | null;
  /** Весь чек и сколько из него заплачено сразу, при покупке. */
  saleTotal: Diram;
  prepaid: Diram;
  /** Сколько остался должен при покупке. */
  amount: Diram;
  paid: Diram;
  /** Списано возвратом товара из этого чека. */
  writtenOff: Diram;
  remaining: Diram;
  status: DebtStatus;
  cashierName: string;
  createdAt: string;
  closedAt: string | null;
}

/** Долг со всем, что было: товары чека, оплаты при покупке, погашения. */
export interface DebtDetailsDto extends DebtDto {
  items: SaleItemDto[];
  salePayments: PaymentDto[];
  payments: DebtPaymentDto[];
}

export interface DebtsSummary {
  /** Сколько всего должны покупатели сейчас. */
  outstanding: Diram;
  openCount: number;
  overdue: Diram;
  overdueCount: number;
}

export interface DebtListDto {
  debts: DebtDto[];
  summary: DebtsSummary;
  /** Сколько долгов под фильтром всего — для страниц по 10. */
  total: number;
  page: number;
  pageSize: number;
}

export interface SettingsDto {
  storeName: string;
  storeAddress: string;
  storePhone: string;
  receiptFooter: string;
  /** Потолок скидки кассира в сотых долях процента: 1000 это 10 %. */
  cashierMaxDiscountBasisPoints: number;
  lowStockThreshold: number;
  /**
   * Смс-чек готов к работе: токен payom задан, смс включены и выбрано имя
   * отправителя. Тогда в окне оплаты есть поле для телефона покупателя.
   */
  smsReady: boolean;
}

export interface PurchaseItemDto {
  id: string;
  productId: string;
  nameRu: string;
  barcode: string;
  quantity: number;
  unitCost: Diram;
  total: Diram;
}

export interface PurchaseDto {
  id: string;
  number: number;
  supplier: string | null;
  note: string | null;
  items: PurchaseItemDto[];
  total: Diram;
  createdAt: string;
  userName: string;
}

export interface AuthTokensDto {
  accessToken: string;
  refreshToken: string;
  user: UserDto;
}

/** Названия событий сокета. Совпадают на сервере и на клиенте. */
export const SocketEvent = {
  STOCK_CHANGED: 'stock.changed',
  PRODUCT_UPSERTED: 'product.upserted',
  PRODUCT_ARCHIVED: 'product.archived',
  SALE_CREATED: 'sale.created',
  SALE_CANCELED: 'sale.canceled',
  RETURN_CREATED: 'return.created',
  SHIFT_OPENED: 'shift.opened',
  SHIFT_CLOSED: 'shift.closed',
  SETTINGS_UPDATED: 'settings.updated',
  CATEGORY_UPSERTED: 'category.upserted',
  PAYMENT_CHANNELS_CHANGED: 'payment-channels.changed',
  DEBT_CHANGED: 'debt.changed',
  ORDER_CHANGED: 'order.changed',
  SALE_UPDATED: 'sale.updated',
  EXPENSE_CHANGED: 'expense.changed',
} as const;
export type SocketEvent = (typeof SocketEvent)[keyof typeof SocketEvent];

export interface StockChangedPayload {
  productId: string;
  stock: number;
  kind: StockMovementKind;
}

export interface SocketEventMap {
  [SocketEvent.STOCK_CHANGED]: StockChangedPayload[];
  [SocketEvent.PRODUCT_UPSERTED]: ProductDto;
  [SocketEvent.PRODUCT_ARCHIVED]: { productId: string };
  [SocketEvent.SALE_CREATED]: SaleDto;
  /** Владелец удалил чек: суммы смены и отчётов пересчитаны. */
  [SocketEvent.SALE_CANCELED]: SaleDto;
  [SocketEvent.RETURN_CREATED]: ReturnDto;
  [SocketEvent.SHIFT_OPENED]: ShiftDto;
  [SocketEvent.SHIFT_CLOSED]: ShiftDto;
  [SocketEvent.SETTINGS_UPDATED]: SettingsDto;
  [SocketEvent.CATEGORY_UPSERTED]: CategoryDto;
  /** Весь справочник целиком: он маленький, а так нечего сводить по частям. */
  [SocketEvent.PAYMENT_CHANNELS_CHANGED]: PaymentChannelDto[];
  /** Долг создан, погашен или уменьшен возвратом. */
  [SocketEvent.DEBT_CHANGED]: DebtDto;
  /** Заказ с сайта создан, изменён, продан или удалён. */
  [SocketEvent.ORDER_CHANGED]: { orderId: string };
  /** У чека поменялось что-то кроме денег: например, дошёл смс-чек. */
  [SocketEvent.SALE_UPDATED]: { saleId: string };
  /**
   * Расход записан, изменён или удалён. shiftId — смена, чью кассу он
   * задел: её «Должно быть в кассе» пересчитано.
   */
  [SocketEvent.EXPENSE_CHANGED]: { expenseId: string; shiftId: string | null };
}
