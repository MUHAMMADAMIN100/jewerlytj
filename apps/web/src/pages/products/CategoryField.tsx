import { useState } from 'react';
import { Check, Plus, X } from 'lucide-react';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { pickName, useTranslation } from '@/shared/lib/i18n';
import { Button, Select, toast } from '@/shared/ui';
import { useCategories, useSaveCategory } from '@/entities/product/api';

/**
 * Выбор категории товара с возможностью создать её тут же.
 *
 * В свежем магазине категорий нет ни одной, а завести их было негде: список
 * открывался пустым, и поле превращалось в тупик. Заводить категории заранее,
 * в другом разделе, до того как появился первый товар, — лишний шаг, который
 * никто не делает.
 *
 * «Без категории» — полноценный пункт списка, а не только серая подсказка:
 * иначе выбранную категорию невозможно снять.
 */
export const NO_CATEGORY = '__none__';

export function CategoryField({
  value,
  onChange,
}: {
  /** Пустая строка означает «без категории». */
  value: string;
  onChange: (categoryId: string) => void;
}) {
  const { t } = useTranslation();
  const { data: categories } = useCategories();
  const saveCategory = useSaveCategory();

  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  const list = categories ?? [];

  async function handleCreate() {
    const trimmed = name.trim();
    if (!trimmed) return;

    try {
      const created = await saveCategory.mutateAsync({ input: { nameRu: trimmed } });
      // Такая категория уже была (сервер вернул её, а не завёл вторую) —
      // выбираем её и честно об этом говорим.
      const existed = list.some((category) => category.id === created.id);
      toast.success(t(existed ? 'categoryExists' : 'categoryCreated'));
      onChange(created.id);
      setCreating(false);
      setName('');
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  if (creating) {
    return (
      <div className="flex flex-col gap-1.5">
        <label htmlFor="new-category" className="text-sm font-medium text-text-muted">
          {t('newCategory')}
        </label>

        <div className="flex items-center gap-2">
          <input
            id="new-category"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                void handleCreate();
              }
              if (event.key === 'Escape') setCreating(false);
            }}
            placeholder={t('categoryName')}
            autoFocus
            className={cn(
              'h-12 min-w-0 flex-1 rounded-xl border border-transparent bg-bg-subtle px-3.5',
              'text-base text-text placeholder:text-text-faint',
              'focus:border-brand focus:bg-surface focus:outline-none focus:ring-4 focus:ring-brand/15',
            )}
          />

          <Button
            variant="primary"
            size="icon"
            className="h-12 w-12 shrink-0"
            disabled={name.trim().length === 0}
            loading={saveCategory.isPending}
            onClick={() => void handleCreate()}
            aria-label={t('save')}
          >
            <Check />
          </Button>

          <Button
            variant="secondary"
            size="icon"
            className="h-12 w-12 shrink-0"
            onClick={() => {
              setCreating(false);
              setName('');
            }}
            aria-label={t('cancel')}
          >
            <X />
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <Select
        label={t('category')}
        value={value === '' ? NO_CATEGORY : value}
        onValueChange={(next) => onChange(next === NO_CATEGORY ? '' : next)}
        options={[
          { value: NO_CATEGORY, label: t('noCategory') },
          ...list.map((category) => ({ value: category.id, label: pickName(category) })),
        ]}
      />

      <button
        type="button"
        onClick={() => setCreating(true)}
        className={cn(
          'flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl',
          'border border-dashed border-border-strong text-sm font-semibold text-text-muted',
          'transition-colors hover:border-brand hover:text-brand-text',
        )}
      >
        <Plus className="size-4" />
        {list.length === 0 ? `${t('noCategoriesYet')} — ${t('add')}` : t('newCategory')}
      </button>
    </div>
  );
}
