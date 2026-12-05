import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';

type Slot =
  | { kind: 'page'; page: number; wideOnly: boolean }
  | { kind: 'gap'; key: string; wideOnly: boolean };

/**
 * Какие номера показать. Рядом с текущей — соседние страницы; на широком
 * экране ещё первая и последняя с многоточием между. На телефоне только
 * соседние: девять кнопок по 44 px в узкий экран не помещаются.
 */
function slots(page: number, pageCount: number): Slot[] {
  const near = new Set<number>();
  for (let candidate = page - 1; candidate <= page + 1; candidate += 1) {
    if (candidate >= 1 && candidate <= pageCount) near.add(candidate);
  }

  const result: Slot[] = [];
  if (!near.has(1)) {
    result.push({ kind: 'page', page: 1, wideOnly: true });
    if (!near.has(2)) result.push({ kind: 'gap', key: 'start', wideOnly: true });
  }
  for (const candidate of [...near].sort((a, b) => a - b)) {
    result.push({ kind: 'page', page: candidate, wideOnly: false });
  }
  if (!near.has(pageCount)) {
    if (!near.has(pageCount - 1)) result.push({ kind: 'gap', key: 'end', wideOnly: true });
    result.push({ kind: 'page', page: pageCount, wideOnly: true });
  }
  return result;
}

/** Страница открывается с начала списка, а не там, где нажали кнопку. */
function scrollToTop() {
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top: 0, behavior: reduce ? 'auto' : 'smooth' });
}

/**
 * Страницы списка: «1–10 из 57» и кнопки ‹ 1 … 4 5 6 … 12 ›.
 *
 * Пока всё помещается на одну страницу, не показывается вовсе.
 */
export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  className,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  className?: string;
}) {
  const { t } = useTranslation();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;

  const current = Math.min(Math.max(1, page), pageCount);
  const from = (current - 1) * pageSize + 1;
  const to = Math.min(total, current * pageSize);

  const go = (next: number) => {
    if (next < 1 || next > pageCount || next === current) return;
    onPageChange(next);
    scrollToTop();
  };

  const arrow =
    'flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border border-border-base bg-surface text-text shadow-card transition-colors hover:border-border-strong disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border-base';

  return (
    <nav
      aria-label={t('pages')}
      data-testid="pagination"
      className={cn('flex flex-col items-center gap-3 sm:flex-row sm:justify-between', className)}
    >
      <p className="text-sm text-text-muted nums" data-testid="pagination-range">
        {from}–{to} {t('pageOf')} {total}
      </p>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          className={arrow}
          onClick={() => go(current - 1)}
          disabled={current === 1}
          aria-label={t('pagePrev')}
        >
          <ChevronLeft className="size-5" aria-hidden />
        </button>

        {slots(current, pageCount).map((slot) =>
          slot.kind === 'gap' ? (
            <span
              key={slot.key}
              aria-hidden
              className={cn(
                'w-6 text-center text-text-faint',
                slot.wideOnly ? 'hidden sm:inline' : 'inline',
              )}
            >
              …
            </span>
          ) : (
            <button
              key={slot.page}
              type="button"
              onClick={() => go(slot.page)}
              aria-label={`${t('pageLabel')} ${slot.page}`}
              aria-current={slot.page === current ? 'page' : undefined}
              className={cn(
                'size-11 shrink-0 cursor-pointer items-center justify-center rounded-full border text-[15px] font-semibold nums transition-colors',
                slot.wideOnly ? 'hidden sm:flex' : 'flex',
                slot.page === current
                  ? 'border-brand-2/50 bg-brand-gradient text-on-brand shadow-glow-brand'
                  : 'border-border-base bg-surface text-text shadow-card hover:border-border-strong',
              )}
            >
              {slot.page}
            </button>
          ),
        )}

        <button
          type="button"
          className={arrow}
          onClick={() => go(current + 1)}
          disabled={current === pageCount}
          aria-label={t('pageNext')}
        >
          <ChevronRight className="size-5" aria-hidden />
        </button>
      </div>
    </nav>
  );
}
