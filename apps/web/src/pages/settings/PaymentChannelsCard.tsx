import { useState, type FormEvent } from 'react';
import { Check, CreditCard, Pencil, Plus, Trash2, X } from 'lucide-react';
import type { PaymentChannelDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { cn } from '@/shared/lib/cn';
import { useTranslation } from '@/shared/lib/i18n';
import { Badge, Button, Card, CardHeader, CardTitle, Input, Switch, toast } from '@/shared/ui';
import { BankLogo } from '@/features/payment/bank-logo';
import {
  useCreatePaymentChannel,
  useDeletePaymentChannel,
  usePaymentChannels,
  useUpdatePaymentChannel,
} from '@/entities/payment-channel/api';

/**
 * Способы безнала: кнопки, которые кассир видит после «Безналичный».
 *
 * Способ с продажами не удаляется, а скрывается переключателем: иначе старые
 * чеки и отчёты остались бы без названия. Удалить можно только тот, по
 * которому ещё ничего не продано, — например, добавленный по ошибке.
 */
export function PaymentChannelsCard() {
  const { t } = useTranslation();
  const { data: channels } = usePaymentChannels();
  const createChannel = useCreatePaymentChannel();
  const updateChannel = useUpdatePaymentChannel();
  const deleteChannel = useDeletePaymentChannel();

  const [name, setName] = useState('');

  async function handleAdd(event: FormEvent) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;

    try {
      await createChannel.mutateAsync({ name: trimmed });
      setName('');
      toast.success(`${trimmed} — ${t('saved').toLowerCase()}`);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="min-w-0">
          <CardTitle>{t('paymentChannels')}</CardTitle>
          <p className="text-sm text-text-muted">{t('paymentChannelsHint')}</p>
        </div>
        <CreditCard className="size-5 shrink-0 text-text-faint" />
      </CardHeader>

      <ul className="divide-y divide-border-base" aria-label={t('paymentChannels')}>
        {(channels ?? []).map((channel) => (
          <ChannelRow
            key={channel.id}
            channel={channel}
            onRename={async (next) => {
              await updateChannel.mutateAsync({
                id: channel.id,
                input: { name: next },
              });
            }}
            onToggle={async (active) => {
              try {
                await updateChannel.mutateAsync({
                  id: channel.id,
                  input: { active },
                });
              } catch (error) {
                toast.error(describeError(error));
              }
            }}
            onDelete={async () => {
              try {
                await deleteChannel.mutateAsync(channel.id);
              } catch (error) {
                toast.error(describeError(error));
              }
            }}
          />
        ))}
      </ul>

      <form
        onSubmit={(event) => void handleAdd(event)}
        className="flex gap-3 border-t border-border-base p-4"
      >
        <div className="min-w-0 flex-1">
          <Input
            aria-label={t('addChannel')}
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={t('channelPlaceholder')}
            maxLength={40}
          />
        </div>
        <Button
          type="submit"
          variant="primary"
          size="lg"
          disabled={!name.trim()}
          loading={createChannel.isPending}
          aria-label={t('addChannel')}
        >
          <Plus />
          <span className="hidden sm:inline">{t('add')}</span>
        </Button>
      </form>
    </Card>
  );
}

function ChannelRow({
  channel,
  onRename,
  onToggle,
  onDelete,
}: {
  channel: PaymentChannelDto;
  onRename: (name: string) => Promise<void>;
  onToggle: (active: boolean) => void;
  onDelete: () => void;
}) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(channel.name);
  const [saving, setSaving] = useState(false);

  async function save(event: FormEvent) {
    event.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || trimmed === channel.name) {
      setEditing(false);
      return;
    }

    setSaving(true);
    try {
      await onRename(trimmed);
      setEditing(false);
    } catch (error) {
      toast.error(describeError(error));
    } finally {
      setSaving(false);
    }
  }

  if (editing) {
    return (
      <li className="px-4 py-3">
        <form onSubmit={(event) => void save(event)} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <Input
              aria-label={t('renameChannel')}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') {
                  event.preventDefault();
                  setDraft(channel.name);
                  setEditing(false);
                }
              }}
              maxLength={40}
              autoFocus
            />
          </div>
          <Button
            type="submit"
            variant="primary"
            size="icon"
            loading={saving}
            aria-label={t('save')}
          >
            <Check />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t('cancel')}
            onClick={() => {
              setDraft(channel.name);
              setEditing(false);
            }}
          >
            <X />
          </Button>
        </form>
      </li>
    );
  }

  return (
    <li
      className="flex items-center justify-between gap-3 px-4 py-3"
      data-testid="payment-channel"
      data-channel-name={channel.name}
    >
      <p
        className={cn(
          'flex min-w-0 items-center gap-2 text-[15px] font-semibold',
          channel.active ? 'text-text' : 'text-text-faint',
        )}
      >
        <BankLogo
          name={channel.name}
          className={cn('size-7', !channel.active && 'opacity-50 grayscale')}
        />
        <span className="truncate">{channel.name}</span>
        {!channel.active && <Badge tone="neutral">{t('channelHidden')}</Badge>}
      </p>

      <div className="flex shrink-0 items-center gap-3">
        <Button
          variant="ghost"
          size="icon"
          aria-label={`${t('renameChannel')}: ${channel.name}`}
          title={t('renameChannel')}
          onClick={() => {
            setDraft(channel.name);
            setEditing(true);
          }}
        >
          <Pencil />
        </Button>

        {!channel.used && (
          <Button
            variant="ghost"
            size="icon"
            className="text-danger"
            aria-label={`${t('deleteChannel')}: ${channel.name}`}
            title={t('deleteChannel')}
            onClick={onDelete}
          >
            <Trash2 />
          </Button>
        )}

        <Switch
          checked={channel.active}
          onCheckedChange={onToggle}
          label={
            <span className="sr-only">
              {channel.active ? t('hideChannel') : t('showChannel')}: {channel.name}
            </span>
          }
        />
      </div>
    </li>
  );
}
