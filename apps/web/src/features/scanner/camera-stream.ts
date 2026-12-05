/**
 * Камера, которая не остывает между сканами.
 *
 * Сканер закрывается после каждого распознанного товара. Если при этом
 * полностью выключать камеру, следующее открытие каждый раз ждёт её запуска
 * и фокусировки — на телефоне это до секунды. Поэтому после закрытия камера
 * ещё немного остаётся включённой и достаётся следующему сканеру готовой.
 *
 * Держится она недолго и гаснет сразу, как только вкладка уходит в фон: камера
 * расходует батарею, и индикатор записи не должен гореть без причины.
 */

const KEEP_WARM_MS = 20_000;

let warm: { stream: MediaStream; timer: number } | null = null;

function stop(stream: MediaStream) {
  stream.getTracks().forEach((track) => track.stop());
}

function dropWarm() {
  if (!warm) return;
  window.clearTimeout(warm.timer);
  stop(warm.stream);
  warm = null;
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) dropWarm();
  });
}

export async function acquireCameraStream(): Promise<MediaStream> {
  if (warm) {
    const { stream, timer } = warm;
    window.clearTimeout(timer);
    warm = null;
    if (stream.getVideoTracks().some((track) => track.readyState === 'live')) return stream;
    stop(stream);
  }

  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: {
      facingMode: { ideal: 'environment' },
      width: { ideal: 1280 },
      height: { ideal: 720 },
      frameRate: { ideal: 30 },
    },
  });
}

export function releaseCameraStream(stream: MediaStream) {
  if (warm && warm.stream !== stream) dropWarm();
  if (document.hidden) {
    stop(stream);
    return;
  }

  // Фонарик гасится сразу: светить в пустоту, пока камера ждёт, незачем.
  const [track] = stream.getVideoTracks();
  void track
    ?.applyConstraints({ advanced: [{ torch: false } as MediaTrackConstraintSet] })
    .catch(() => undefined);

  warm = {
    stream,
    timer: window.setTimeout(() => {
      stop(stream);
      warm = null;
    }, KEEP_WARM_MS),
  };
}
