/**
 * Звук сканирования.
 *
 * Кассир при скане смотрит на товар, а не на экран, поэтому результат должен
 * быть слышен: короткий высокий «бип» — товар принят, низкий двойной — кода
 * нет в базе. Вибрация дублирует звук там, где она есть (на iPhone браузер
 * вибрировать не умеет, там остаётся только звук).
 *
 * Звук синтезируется, а не проигрывается из файла: нечего загружать, и он
 * звучит без задержки на декодирование.
 */

let context: AudioContext | null = null;

function getContext(): AudioContext | null {
  if (context) return context;

  const Ctor =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;

  try {
    context = new Ctor();
  } catch {
    return null;
  }
  return context;
}

/**
 * Разрешает звук заранее.
 *
 * Браузеры, особенно Safari, включают звук страницы только в ответ на касание.
 * Поэтому вызывается прямо в обработчике нажатия кнопки «Сканировать»: к
 * моменту распознавания звук уже разрешён.
 */
export function primeScanSound() {
  const audio = getContext();
  if (audio?.state === 'suspended') void audio.resume().catch(() => undefined);
}

function tone(audio: AudioContext, frequency: number, start: number, duration: number) {
  const oscillator = audio.createOscillator();
  const gain = audio.createGain();

  oscillator.type = 'square';
  oscillator.frequency.value = frequency;

  // Короткие нарастание и спад убирают щелчок в начале и конце звука.
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(0.12, start + 0.005);
  gain.gain.setValueAtTime(0.12, start + duration - 0.015);
  gain.gain.linearRampToValueAtTime(0, start + duration);

  oscillator.connect(gain).connect(audio.destination);
  oscillator.start(start);
  oscillator.stop(start + duration);
}

export function playScanFeedback(kind: 'ok' | 'error') {
  if (kind === 'ok') {
    navigator.vibrate?.(60);
  } else {
    navigator.vibrate?.([80, 60, 80]);
  }

  const audio = getContext();
  if (!audio) return;
  if (audio.state === 'suspended') void audio.resume().catch(() => undefined);

  const now = audio.currentTime + 0.01;
  if (kind === 'ok') {
    tone(audio, 2400, now, 0.09);
  } else {
    tone(audio, 330, now, 0.12);
    tone(audio, 330, now + 0.18, 0.12);
  }
}
