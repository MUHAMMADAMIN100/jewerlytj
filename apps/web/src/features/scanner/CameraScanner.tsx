import { useEffect, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Flashlight, FlashlightOff, Loader2 } from 'lucide-react';
import { isChunkLoadError, reloadIfNewVersion } from '@/shared/lib/app-update';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { acquireCameraStream, releaseCameraStream } from './camera-stream';
import { playScanFeedback } from './scan-sound';

/**
 * Сканирование камерой телефона.
 *
 * Сканер один на всё приложение и ведёт себя везде одинаково: распознал код —
 * пискнул, показал зелёную галочку и закрылся. Если код не подошёл (товара
 * нет в базе), звучит другой сигнал, под рамкой появляется причина, и камера
 * продолжает работать — можно сразу навести на другой код.
 *
 * Скорость:
 * — распознаётся не весь кадр, а полоса на высоте рамки прицела. Пикселей в
 *   разы меньше, а штрихкод кассир и так держит в рамке;
 * — ищутся только товарные форматы (EAN, UPC, Code 128), без QR и прочего;
 * — кадр проверяется каждый раз, когда камера отдаёт новый, а не раз в
 *   полсекунды, как по умолчанию делает библиотека zxing;
 * — распознаватель загружается заранее ({@link preloadScanner}), а камера не
 *   выключается сразу после закрытия (см. camera-stream).
 */

/** Результат, который возвращает владелец сканера на распознанный код. */
export type ScanOutcome = { ok: true } | { ok: false; message: string };

/** Сколько видна зелёная галочка перед закрытием. */
const SUCCESS_HOLD_MS = 350;
/** Отклонённый код не принимается повторно, пока камера смотрит на него. */
const REJECT_SUPPRESSION_MS = 2500;
/** Сколько висит сообщение об ошибке под рамкой. */
const ERROR_VISIBLE_MS = 2500;

interface Engine {
  decode: (canvas: HTMLCanvasElement) => Promise<string | null>;
}

interface DetectedBarcode {
  rawValue: string;
}

interface BarcodeDetectorLike {
  detect: (source: CanvasImageSource) => Promise<DetectedBarcode[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: {
      new (options?: { formats?: string[] }): BarcodeDetectorLike;
      getSupportedFormats?: () => Promise<string[]>;
    };
  }
}

const NATIVE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

let enginePromise: Promise<Engine> | null = null;

/**
 * Встроенный в браузер распознаватель (Android, Chrome) работает силами
 * системы и быстрее всего. Где его нет (iPhone, Chrome на компьютере) —
 * библиотека zxing, настроенная только на товарные форматы.
 */
async function createEngine(): Promise<Engine> {
  const Native = window.BarcodeDetector;
  if (Native) {
    try {
      const supported = (await Native.getSupportedFormats?.()) ?? NATIVE_FORMATS;
      const formats = NATIVE_FORMATS.filter((format) => supported.includes(format));
      if (formats.length > 0) {
        const detector = new Native({ formats });
        return {
          decode: async (canvas) => (await detector.detect(canvas))[0]?.rawValue ?? null,
        };
      }
    } catch {
      // Класс есть, но не работает — берём библиотеку.
    }
  }

  const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
    import('@zxing/browser'),
    import('@zxing/library'),
  ]);

  const hints = new Map<unknown, unknown>([
    [
      DecodeHintType.POSSIBLE_FORMATS,
      [
        BarcodeFormat.EAN_13,
        BarcodeFormat.EAN_8,
        BarcodeFormat.UPC_A,
        BarcodeFormat.UPC_E,
        BarcodeFormat.CODE_128,
      ],
    ],
  ]);
  const reader = new BrowserMultiFormatOneDReader(hints as never);

  return {
    decode: async (canvas) => {
      try {
        return reader.decodeFromCanvas(canvas).getText();
      } catch {
        // В кадре нет штрихкода — обычное дело.
        return null;
      }
    },
  };
}

function getEngine(): Promise<Engine> {
  enginePromise ??= createEngine().catch((error: unknown) => {
    enginePromise = null;
    throw error;
  });
  return enginePromise;
}

/**
 * Загружает распознаватель заранее — в свободную минуту после открытия
 * кассы или формы товара, чтобы по нажатию «Сканировать» не ждать сети.
 */
export function preloadScanner() {
  void getEngine().catch(() => undefined);
}

type Feedback = { kind: 'ok' } | { kind: 'error'; message: string } | null;

export function CameraScanner({
  onDetected,
  onDone,
  className,
}: {
  /** Что делать с кодом. Ничего не вернуть — то же, что успех. */
  onDetected: (barcode: string) => ScanOutcome | void | Promise<ScanOutcome | void>;
  /** Вызывается после успешного скана, когда галочку уже видно, — пора закрываться. */
  onDone?: () => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const videoRef = useRef<HTMLVideoElement>(null);
  const aimRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);

  const [status, setStatus] = useState<'starting' | 'running' | 'error'>('starting');
  const [errorMessage, setErrorMessage] = useState('');
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [torchAvailable, setTorchAvailable] = useState(false);
  const [torchOn, setTorchOn] = useState(false);

  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  // Перевод читается через ссылку: камера запускается один раз, и смена
  // языка не должна её перезапускать.
  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    let stream: MediaStream | null = null;
    let stopped = false;
    let frameHandle = 0;
    const timers: number[] = [];
    let busy = false;
    let rejected = { value: '', at: 0 };

    const canvas = document.createElement('canvas');
    // Частое чтение пикселей: браузер держит холст в обычной памяти, а не
    // в видеокарте, откуда каждое чтение шло бы медленно.
    const context = canvas.getContext('2d', { willReadFrequently: true });

    /**
     * Вырезает из кадра полосу на высоте рамки прицела.
     *
     * Видео растянуто на экран с обрезкой краёв (object-cover), поэтому
     * положение рамки пересчитывается из координат экрана в пиксели кадра.
     * Полоса берётся вдвое выше рамки: руки дрожат, и код не обязан лежать
     * ровно в ней. По ширине же берётся весь кадр: поднесённый близко код
     * бывает шире рамки, а без краёв штрихкод не читается.
     */
    function captureAimArea(video: HTMLVideoElement): boolean {
      const aim = aimRef.current;
      const videoWidth = video.videoWidth;
      const videoHeight = video.videoHeight;
      if (!context || !aim || videoWidth === 0 || videoHeight === 0) return false;

      const box = video.getBoundingClientRect();
      const frame = aim.getBoundingClientRect();
      if (box.width === 0 || box.height === 0) return false;

      const scale = Math.max(box.width / videoWidth, box.height / videoHeight);
      const offsetY = (box.height - videoHeight * scale) / 2;

      const margin = frame.height * 0.5;
      const top = (frame.top - box.top - margin - offsetY) / scale;
      const bottom = (frame.bottom - box.top + margin - offsetY) / scale;

      const sx = 0;
      const sw = videoWidth;
      const sy = Math.max(0, Math.floor(top));
      const sh = Math.min(videoHeight, Math.ceil(bottom)) - sy;
      if (sh <= 0) return false;

      if (canvas.width !== sw || canvas.height !== sh) {
        canvas.width = sw;
        canvas.height = sh;
      }
      context.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
      return true;
    }

    async function handle(value: string) {
      const now = Date.now();
      if (rejected.value === value && now - rejected.at < REJECT_SUPPRESSION_MS) return;

      busy = true;
      let outcome: ScanOutcome | void;
      try {
        outcome = await onDetectedRef.current(value);
      } catch {
        outcome = { ok: false, message: tRef.current('scanProcessFailed') };
      }
      if (stopped) return;

      if (!outcome || outcome.ok) {
        playScanFeedback('ok');
        setFeedback({ kind: 'ok' });
        // Сканер больше не распознаёт: следующий кадр с тем же кодом добавил
        // бы товар второй раз, пока окно закрывается.
        timers.push(window.setTimeout(() => onDoneRef.current?.(), SUCCESS_HOLD_MS));
        return;
      }

      playScanFeedback('error');
      rejected = { value, at: Date.now() };
      setFeedback({ kind: 'error', message: outcome.message });
      timers.push(
        window.setTimeout(() => {
          setFeedback((current) => (current?.kind === 'error' ? null : current));
        }, ERROR_VISIBLE_MS),
      );
      busy = false;
    }

    async function loop(engine: Engine) {
      if (stopped) return;
      const video = videoRef.current;

      if (!busy && video && video.readyState >= 2 && captureAimArea(video)) {
        try {
          const value = await engine.decode(canvas);
          if (value && !stopped && !busy) void handle(value);
        } catch {
          // Отдельный неудачный кадр — обычное дело при движении камеры.
        }
      }

      if (!stopped) frameHandle = requestAnimationFrame(() => void loop(engine));
    }

    async function start() {
      try {
        // Камера и распознаватель запускаются одновременно: пока одно
        // включается, другое успевает загрузиться.
        const [acquired, engine] = await Promise.all([acquireCameraStream(), getEngine()]);
        stream = acquired;

        if (stopped) {
          releaseCameraStream(acquired);
          return;
        }

        const video = videoRef.current;
        if (!video) return;

        const [track] = acquired.getVideoTracks();
        trackRef.current = track ?? null;
        const capabilities = (track?.getCapabilities?.() ?? {}) as MediaTrackCapabilities & {
          focusMode?: string[];
          torch?: boolean;
        };

        // Непрерывная автофокусировка: без неё часть телефонов фокусируется
        // один раз на дальний план, и код вблизи остаётся размытым.
        if (capabilities.focusMode?.includes('continuous')) {
          void track
            ?.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            })
            .catch(() => undefined);
        }
        setTorchAvailable(capabilities.torch === true);

        video.srcObject = acquired;
        await video.play();
        if (stopped) return;
        setStatus('running');

        frameHandle = requestAnimationFrame(() => void loop(engine));
      } catch (error) {
        if (stopped) return;
        // Библиотека распознавания не скачалась, а на сайте уже новая
        // версия: страница перезагрузится — «камера не запустилась» было бы
        // неправдой. Корзина переживёт перезагрузку.
        if (isChunkLoadError(error) && (await reloadIfNewVersion())) return;
        if (stopped) return;
        setStatus('error');
        setErrorMessage(
          tRef.current(
            error instanceof DOMException && error.name === 'NotAllowedError'
              ? 'cameraDenied'
              : 'cameraFailed',
          ),
        );
      }
    }

    void start();

    return () => {
      stopped = true;
      cancelAnimationFrame(frameHandle);
      timers.forEach((timer) => window.clearTimeout(timer));
      trackRef.current = null;
      if (stream) releaseCameraStream(stream);
    };
  }, []);

  function toggleTorch() {
    const track = trackRef.current;
    if (!track) return;
    const next = !torchOn;
    void track
      .applyConstraints({ advanced: [{ torch: next } as MediaTrackConstraintSet] })
      .then(() => setTorchOn(next))
      .catch(() => setTorchAvailable(false));
  }

  return (
    <div
      className={cn('relative overflow-hidden rounded-3xl bg-black', className)}
      data-scan-state={feedback?.kind ?? status}
    >
      <video
        ref={videoRef}
        className="h-full w-full object-cover"
        playsInline
        muted
        // iOS не запускает воспроизведение без этого атрибута.
        autoPlay
      />

      {/* Рамка прицела: показывает, куда наводить. Распознаётся полоса вокруг
          неё, поэтому держится она и во время загрузки — по ней считается
          область кадра. */}
      <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
        <div
          ref={aimRef}
          className={cn(
            'relative h-32 w-4/5 max-w-xs transition-colors',
            status !== 'running' && 'invisible',
          )}
        >
          {(['left-0 top-0 rounded-tl-lg border-l-4 border-t-4', 'right-0 top-0 rounded-tr-lg border-r-4 border-t-4', 'bottom-0 left-0 rounded-bl-lg border-b-4 border-l-4', 'bottom-0 right-0 rounded-br-lg border-b-4 border-r-4'] as const).map(
            (corner) => (
              <span
                key={corner}
                className={cn(
                  'absolute size-8',
                  corner,
                  feedback?.kind === 'ok'
                    ? 'border-success'
                    : feedback?.kind === 'error'
                      ? 'border-danger'
                      : 'border-brand',
                )}
              />
            ),
          )}

          {/* Подсказка и причина отказа — сразу под рамкой, куда кассир и так
              смотрит. Внизу окна их перекрывало уведомление о прошлом скане. */}
          {status === 'running' && feedback?.kind !== 'ok' && (
            <div className="absolute inset-x-[-2rem] top-full mt-4 flex justify-center">
              {feedback?.kind === 'error' ? (
                <p
                  role="alert"
                  className="flex items-center gap-2 rounded-full bg-danger px-4 py-2 text-center text-sm font-semibold text-white animate-in-up"
                >
                  <AlertTriangle className="size-4 shrink-0" aria-hidden />
                  {feedback.message}
                </p>
              ) : (
                <p className="rounded-full bg-black/50 px-4 py-1.5 backdrop-blur-sm text-center text-sm font-medium text-white">
                  {t('scanning')}
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {torchAvailable && status === 'running' && (
        <button
          type="button"
          onClick={toggleTorch}
          aria-label={torchOn ? t('torchOff') : t('torchOn')}
          aria-pressed={torchOn}
          className={cn(
            'absolute right-3 top-3 flex size-11 cursor-pointer items-center justify-center rounded-full',
            torchOn ? 'bg-white text-black' : 'bg-black/50 text-white hover:bg-black/70',
          )}
        >
          {torchOn ? <FlashlightOff className="size-5" /> : <Flashlight className="size-5" />}
        </button>
      )}

      {status === 'starting' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/80 text-white">
          <Loader2 className="size-8 animate-spin" />
          <p className="text-sm">{t('loading')}</p>
        </div>
      )}

      {status === 'error' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/85 px-6 text-center text-white">
          <AlertTriangle className="size-8 text-warning" />
          <p className="text-sm font-medium">{errorMessage}</p>
        </div>
      )}

      {/* Успех: вся картинка заливается зелёным — это видно боковым зрением,
          даже если кассир смотрит на товар. «Код считан», а не «Добавлено»:
          на кассе после скана сначала показывается товар, и в корзину его
          кладут кнопкой, а в карточке товара код только вписывается в поле. */}
      {feedback?.kind === 'ok' && (
        <div
          role="status"
          className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-success/80 text-white animate-in-fade"
        >
          <CheckCircle2 className="size-16" />
          <p className="text-lg font-bold">{t('scanRead')}</p>
        </div>
      )}

    </div>
  );
}
