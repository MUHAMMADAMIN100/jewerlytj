/**
 * Печать в отдельном окне: чек и этикетки.
 *
 * Окно печати — новый документ, стили приложения в него не попадают, поэтому
 * шрифт подключается заново. Тот же Onest, что в интерфейсе (index.html): чек
 * на бумаге выглядит так же, как на экране.
 */
export const PRINT_FONT_STYLESHEET =
  'https://fonts.googleapis.com/css2?family=Onest:wght@400..800&display=swap';

export const PRINT_FONT_FAMILY = "'Onest', Arial, sans-serif";

/** Теги подключения шрифта для <head> окна печати. */
export const PRINT_FONT_LINKS = `<link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link href="${PRINT_FONT_STYLESHEET}" rel="stylesheet" />`;

/**
 * Печатает, когда шрифт загрузился, но не позже чем через полторы секунды:
 * без сети он не придёт, и печать должна пройти запасным шрифтом.
 * Печать откладывается до отрисовки: иначе часть браузеров печатает пустой
 * лист, не дождавшись раскладки.
 */
export function printWhenFontsReady(printWindow: Window): void {
  let printed = false;
  const print = () => {
    if (printed) return;
    printed = true;
    printWindow.print();
    printWindow.close();
  };
  printWindow.setTimeout(print, 1500);
  void printWindow.document.fonts?.ready.then(() => printWindow.setTimeout(print, 100));
}
