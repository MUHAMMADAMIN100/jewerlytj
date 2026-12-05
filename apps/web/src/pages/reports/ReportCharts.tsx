import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatMoney } from '@chrono/shared';
import { useTranslation } from '@/shared/lib/i18n';
import type { DailyPoint } from '@/entities/report/api';

/**
 * Диаграммы отчётов.
 *
 * Отдельный файл, загружаемый лениво: библиотека графиков — самая тяжёлая
 * зависимость проекта, и на экране кассы её быть не должно.
 *
 * Правила одинаковые для обеих: одна ось (выручка и прибыль в одних
 * сомони), тонкие метки со скруглённым концом, подсказка при наведении,
 * цвета из переменных темы. Клик по столбцу или сектору открывает окно с
 * подробностями — метка шире самой себя по зоне нажатия за счёт курсора.
 */

const tooltipStyle = {
  background: 'var(--surface-raised)',
  border: '1px solid var(--border)',
  borderRadius: 12,
  color: 'var(--text)',
  fontSize: 13,
  boxShadow: 'var(--elev-2)',
};

/**
 * Строки и заголовок подсказки. Без явного цвета recharts красит строку в
 * свой почти чёрный — на тёмной теме её было не прочитать, а в строках
 * «по дням» текст брал цвет серии. Текст — всегда цветом текста темы.
 */
const tooltipItemStyle = { color: 'var(--text)', fontWeight: 600 };
const tooltipLabelStyle = { color: 'var(--text-muted)', marginBottom: 2 };

const axisTick = { fill: 'var(--text-faint)', fontSize: 12 };

function shortDate(date: string): string {
  return new Date(`${date}T00:00:00`).toLocaleDateString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
  });
}

/** Сумма для подписи оси: без дирамов и с «к» для тысяч. */
function compactMoney(value: number): string {
  const somoni = value / 100;
  return Math.abs(somoni) >= 1000
    ? `${Math.round(somoni / 100) / 10}к`
    : String(Math.round(somoni));
}

/**
 * Выручка по дням — столбцы, прибыль — линия поверх на той же оси.
 * Показывается и для одного дня: один столбец тоже отвечает на вопрос.
 */
export function DailyChart({
  data,
  onPick,
  compact = false,
  fill = false,
}: {
  data: DailyPoint[];
  onPick?: (date: string) => void;
  compact?: boolean;
  /** Растянуться на всю высоту карточки — когда рядом карточка выше. */
  fill?: boolean;
}) {
  const { t } = useTranslation();
  const points = data.map((point) => ({ ...point, label: shortDate(point.date) }));

  return (
    <div className={compact ? 'h-36 w-full' : fill ? 'h-full min-h-64 w-full' : 'h-64 w-full'}>
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart
          data={points}
          margin={{ top: 8, right: 4, bottom: 0, left: -8 }}
          onClick={(state) => {
            const index = state?.activeTooltipIndex;
            const point = typeof index === 'number' ? points[index] : undefined;
            if (point && onPick) onPick(point.date);
          }}
          style={onPick ? { cursor: 'pointer' } : undefined}
        >
          <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" vertical={false} />
          <XAxis
            dataKey="label"
            tick={axisTick}
            tickLine={false}
            axisLine={{ stroke: 'var(--border)' }}
            hide={compact}
          />
          <YAxis
            tick={axisTick}
            tickLine={false}
            axisLine={false}
            tickFormatter={compactMoney}
            width={44}
            hide={compact}
          />
          <Tooltip
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
            cursor={{ fill: 'var(--brand-soft)', opacity: 0.6 }}
            formatter={(value: number, name: string) => [
              formatMoney(value, { withCurrency: true }),
              name,
            ]}
          />
          <Bar
            dataKey="revenue"
            name={t('revenue')}
            fill="var(--brand)"
            radius={[4, 4, 0, 0]}
            maxBarSize={36}
            // Без анимации появления: столбцы рисуются сразу. С ней они
            // оставались пустыми, пока шла анимация, а касса не витрина.
            isAnimationActive={false}
          />
          <Line
            dataKey="profit"
            name={t('profit')}
            type="monotone"
            stroke="var(--success)"
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, stroke: 'var(--surface)', fill: 'var(--success)' }}
            activeDot={{ r: 5 }}
            isAnimationActive={false}
          />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

export interface PaymentSlice {
  key: string;
  name: string;
  amount: number;
  /** Слот палитры: 1 — наличные, дальше банки по порядку справочника. */
  slot: number;
}

/** Кольцо способов оплаты. Пустые способы в кольцо не попадают. */
export function PaymentsDonut({
  slices,
  onPick,
}: {
  slices: PaymentSlice[];
  onPick: (key: string) => void;
}) {
  const visible = slices.filter((slice) => slice.amount > 0);

  return (
    <div className="h-48 w-48 shrink-0">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Tooltip
            contentStyle={tooltipStyle}
            itemStyle={tooltipItemStyle}
            labelStyle={tooltipLabelStyle}
            formatter={(value: number, name: string) => [
              formatMoney(value, { withCurrency: true }),
              name,
            ]}
          />
          <Pie
            data={visible}
            dataKey="amount"
            nameKey="name"
            innerRadius="62%"
            outerRadius="100%"
            paddingAngle={visible.length > 1 ? 2 : 0}
            stroke="var(--surface)"
            strokeWidth={2}
            cornerRadius={4}
            onClick={(slice: PaymentSlice) => onPick(slice.key)}
            style={{ cursor: 'pointer' }}
            isAnimationActive={false}
          >
            {visible.map((slice) => (
              <Cell key={slice.key} fill={`var(--chart-${slice.slot})`} />
            ))}
          </Pie>
        </PieChart>
      </ResponsiveContainer>
    </div>
  );
}
