/**
 * Нормализация текста для поиска.
 *
 * Поиск не полагается на ILIKE и на сравнение без учёта регистра средствами
 * PostgreSQL: приведение регистра там зависит от локали базы, и в кластере с
 * локалью C кириллица и таджикские буквы не сворачиваются вовсе — поиск по
 * слову «наушники» молча не находит «Наушники». Вместо этого товар хранит
 * заранее приведённую строку, а она считается здесь, средствами JavaScript,
 * одинаково на любом сервере.
 *
 * Побочная выгода: обычный `contains` по готовому полю работает быстрее, чем
 * ILIKE по нескольким колонкам сразу.
 */

/** Приводит строку к виду, в котором её сравнивают при поиске. */
export function normalizeForSearch(value: string): string {
  return value
    .toLowerCase()
    // Ё и ё пишут и печатают непоследовательно, поэтому сводятся к Е.
    .replace(/ё/g, 'е')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Только цифры телефона: «+992 90 981-32-23» и «90981» ищутся одинаково. */
export function phoneDigits(value: string): string {
  return value.replace(/\D/g, '');
}

/** Поисковая строка долга: имя и цифры телефона. */
export function buildDebtSearchText(parts: { customerName: string; customerPhone: string }): string {
  return normalizeForSearch(`${parts.customerName} ${phoneDigits(parts.customerPhone)}`);
}

/**
 * Собирает поисковую строку карточки товара.
 *
 * Включает оба названия, артикул и штрихкод, чтобы одно поле закрывало все
 * способы, которыми кассир ищет товар.
 */
export function buildProductSearchText(parts: {
  nameRu: string;
  nameTj: string;
  sku?: string | null;
  barcode?: string | null;
}): string {
  return normalizeForSearch(
    [parts.nameRu, parts.nameTj, parts.sku ?? '', parts.barcode ?? ''].filter(Boolean).join(' '),
  );
}
