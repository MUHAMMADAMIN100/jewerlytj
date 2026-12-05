import JsBarcode from 'jsbarcode';
import { useEffect, useRef, useState } from 'react';
import { formatMoney, type ProductDto } from '@chrono/shared';
import { useTranslation } from '@/shared/lib/i18n';
import { PRINT_FONT_FAMILY, PRINT_FONT_LINKS, printWhenFontsReady } from '@/shared/lib/print';
import { Button, Dialog, Input, SegmentedControl, Switch } from '@/shared/ui';

/**
 * Печать этикеток со штрихкодом.
 *
 * Два формата: лист A4 с сеткой наклеек — чтобы обклеить всю поставку за один
 * проход обычного принтера, и одиночная этикетка 58×40 мм для термопринтера.
 *
 * Штрихкод рисуется в SVG и печатается браузером. Вариант с PDF на сервере
 * потребовал бы встраивать шрифт с кириллицей и таджикскими буквами и всё
 * равно давал бы риск получить квадратики вместо «ғ» и «ҳ» на названии.
 */

type LabelFormat = 'a4' | 'thermal';

/** Размеры одной наклейки на листе A4, в миллиметрах. */
const A4_LABEL = { width: 48.5, height: 25, columns: 4 };

function renderBarcodeSvg(barcode: string, compact: boolean): string {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'svg');

  try {
    JsBarcode(node, barcode, {
      format: 'EAN13',
      width: compact ? 1.4 : 1.8,
      height: compact ? 32 : 46,
      fontSize: compact ? 12 : 16,
      margin: 0,
      displayValue: true,
      font: PRINT_FONT_FAMILY,
    });
  } catch {
    // Код может не быть валидным EAN-13 — например, заводской Code128.
    // Тогда рисуем тем же способом, но без проверки формата.
    JsBarcode(node, barcode, {
      format: 'CODE128',
      width: compact ? 1.1 : 1.4,
      height: compact ? 32 : 46,
      fontSize: compact ? 12 : 16,
      margin: 0,
      displayValue: true,
      font: PRINT_FONT_FAMILY,
    });
  }

  return node.outerHTML;
}

export function LabelPrintDialog({
  product,
  open,
  onOpenChange,
}: {
  product: ProductDto | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { t } = useTranslation();
  const [format, setFormat] = useState<LabelFormat>('a4');
  const [copies, setCopies] = useState(12);
  const [withPrice, setWithPrice] = useState(true);
  const previewRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open || !product || !previewRef.current) return;
    previewRef.current.innerHTML = renderBarcodeSvg(product.barcode, format === 'a4');
  }, [open, product, format]);

  if (!product) return null;

  function buildLabelHtml(item: ProductDto, compact: boolean): string {
    const barcodeSvg = renderBarcodeSvg(item.barcode, compact);

    return `
      <div class="label">
        <div class="name">${escapeHtml(item.nameRu)}</div>
        <div class="code">${barcodeSvg}</div>
        ${withPrice ? `<div class="price">${formatMoney(item.price)} с.</div>` : ''}
      </div>`;
  }

  function handlePrint() {
    if (!product) return;

    const compact = format === 'a4';
    const labels = Array.from({ length: copies }, () => buildLabelHtml(product, compact)).join('');

    const pageCss =
      format === 'a4'
        ? `@page { size: A4; margin: 8mm 6mm; }
           /* Наклейки на листе идут встык: четыре по 48,5 мм — это 194 мм из
              198 мм между полями, на зазоры места нет. */
           .sheet { display: grid; grid-template-columns: repeat(${A4_LABEL.columns}, ${A4_LABEL.width}mm); gap: 0; }
           .label { width: ${A4_LABEL.width}mm; height: ${A4_LABEL.height}mm; }`
        : `@page { size: 58mm 40mm; margin: 2mm; }
           .sheet { display: block; }
           .label { width: 54mm; height: 36mm; page-break-after: always; }`;

    const printWindow = window.open('', '_blank', 'width=760,height=900');
    if (!printWindow) return;

    printWindow.document.write(`<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>${escapeHtml(product.nameRu)}</title>
    ${PRINT_FONT_LINKS}
    <style>
      ${pageCss}
      * { box-sizing: border-box; }
      body { margin: 0; font-family: ${PRINT_FONT_FAMILY}; color: #000; }
      .label {
        display: flex; flex-direction: column; align-items: center; justify-content: center;
        gap: 1mm; padding: 1mm; overflow: hidden; text-align: center;
      }
      .name {
        font-size: ${compact ? '7pt' : '10pt'}; font-weight: 600; line-height: 1.15;
        max-height: ${compact ? '7mm' : '10mm'}; overflow: hidden;
      }
      .code svg { max-width: 100%; height: auto; }
      .price { font-size: ${compact ? '10pt' : '14pt'}; font-weight: 800; }
    </style>
  </head>
  <body><div class="sheet">${labels}</div></body>
</html>`);

    printWindow.document.close();
    printWindow.focus();
    // Раньше окно печатало через 300 мс, не подключив шрифт вовсе, и этикетка
    // выходила запасным Arial. Теперь ждёт шрифт, как чек.
    printWhenFontsReady(printWindow);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('printLabel')}
      description={product.nameRu}
      size="sm"
      footer={
        <Button variant="primary" size="lg" block onClick={handlePrint}>
          {t('print')}
        </Button>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-border-base/70 bg-white p-4 shadow-card">
          <p className="text-sm font-semibold text-black">{product.nameRu}</p>
          <div ref={previewRef} className="[&_svg]:max-w-full" />
          {withPrice && (
            <p className="text-lg font-extrabold text-black nums">
              {formatMoney(product.price)} с.
            </p>
          )}
        </div>

        <SegmentedControl
          value={format}
          onChange={setFormat}
          options={[
            { value: 'a4', label: 'A4' },
            { value: 'thermal', label: '58×40' },
          ]}
        />

        <Input
          label={t('quantity')}
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          value={String(copies)}
          onChange={(event) => {
            const next = Number(event.target.value);
            setCopies(Number.isFinite(next) ? Math.min(200, Math.max(1, next)) : 1);
          }}
        />

        <Switch checked={withPrice} onCheckedChange={setWithPrice} label={t('price')} />
      </div>
    </Dialog>
  );
}

/** Экранирует текст, попадающий в разметку окна печати. */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
