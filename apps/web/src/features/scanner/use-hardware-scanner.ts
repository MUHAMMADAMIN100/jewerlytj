import { useEffect, useRef } from 'react';

/**
 * Приём штрихкода с USB- или Bluetooth-сканера.
 *
 * Такой сканер прикидывается клавиатурой: он «печатает» код и жмёт Enter.
 * Отличить его от человека можно только по скорости.
 *
 * Скорость проверяется по всей последовательности, а не по каждой паре
 * соседних символов. Пооконная проверка с коротким порогом выглядит строже,
 * но на деле хрупка: браузер, занятый перерисовкой каталога, задерживает одно
 * событие на сотню миллисекунд, код разрывается пополам, и сканирование
 * молча теряется — кассир жмёт сканером второй и третий раз, не понимая, что
 * происходит.
 *
 * Поэтому пауза между символами терпима, а средний темп — нет: человек
 * физически не печатает тринадцать символов со скоростью тридцать
 * миллисекунд на знак.
 */

/**
 * Пауза, после которой считается, что начался новый код.
 *
 * Взята с запасом: заминка браузера не должна разрывать одно сканирование.
 */
const NEW_SEQUENCE_GAP_MS = 120;

/** Средний темп, выше которого ввод точно не человеческий. */
const MAX_AVERAGE_MS_PER_CHAR = 35;

/** Короткие последовательности игнорируются: это случайные нажатия. */
const MIN_BARCODE_LENGTH = 4;

export function useHardwareScanner(
  onScan: (barcode: string) => void,
  options: { enabled?: boolean } = {},
): void {
  const { enabled = true } = options;

  const bufferRef = useRef('');
  const startedAtRef = useRef(0);
  const lastKeyTimeRef = useRef(0);

  // Обработчик в ссылке, чтобы смена колбэка не переподписывала слушатель на
  // каждую перерисовку корзины.
  const onScanRef = useRef(onScan);
  onScanRef.current = onScan;

  useEffect(() => {
    if (!enabled) return;

    function handleKeyDown(event: KeyboardEvent) {
      const now = Date.now();
      const gap = now - lastKeyTimeRef.current;
      lastKeyTimeRef.current = now;

      if (event.key === 'Enter') {
        const barcode = bufferRef.current;
        const startedAt = startedAtRef.current;
        bufferRef.current = '';

        if (barcode.length < MIN_BARCODE_LENGTH) return;

        // Один символ приходит мгновенно, поэтому темп считается по
        // промежуткам между символами, а их на единицу меньше.
        const intervals = barcode.length - 1;
        const averageMs = intervals > 0 ? (now - startedAt) / intervals : 0;
        if (averageMs > MAX_AVERAGE_MS_PER_CHAR) return;

        // Enter от сканера не должен отправлять форму, в которой стоит
        // курсор: иначе половина сканирований превращается в сохранение
        // недозаполненной карточки товара.
        event.preventDefault();
        onScanRef.current(barcode);
        return;
      }

      // Сканеры шлют только печатные символы; модификаторы и стрелки — от
      // человека.
      if (event.key.length !== 1 || event.ctrlKey || event.altKey || event.metaKey) {
        return;
      }

      if (gap > NEW_SEQUENCE_GAP_MS || bufferRef.current === '') {
        bufferRef.current = event.key;
        startedAtRef.current = now;
        return;
      }

      bufferRef.current += event.key;
    }

    document.addEventListener('keydown', handleKeyDown, true);
    return () => document.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled]);
}
