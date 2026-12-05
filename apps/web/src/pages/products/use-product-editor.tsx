import { useState, type ReactNode } from 'react';
import type { ProductDto } from '@chrono/shared';
import { describeError } from '@/shared/api/client';
import { useTranslation } from '@/shared/lib/i18n';
import { toast } from '@/shared/ui';
import { useArchiveProduct, useRegenerateBarcode, useUpdateProduct } from '@/entities/product/api';
import { useCartStore } from '@/features/cart/model';
import { ConfirmArchiveDialog } from './ConfirmArchiveDialog';
import { ProductFormDialog } from './ProductFormDialog';

export interface ProductEditor {
  /** Форма нового товара. */
  openNew: () => void;
  /** Форма существующего товара. */
  edit: (product: ProductDto) => void;
  /** Удаление: сначала подтверждение, потом архив. */
  archive: (product: ProductDto) => void;
  /** Окна формы и подтверждения — вставляются в разметку страницы. */
  dialogs: ReactNode;
}

/**
 * Правка и удаление товара — одно и то же на странице товаров и на кассе.
 *
 * Хук держит состояние окон и все обработчики, а страница только вызывает
 * edit/archive и вставляет dialogs: иначе форма, подтверждение, тосты и
 * очистка корзины дублировались бы в двух местах и рано или поздно разошлись.
 */
export function useProductEditor(): ProductEditor {
  const { t } = useTranslation();
  const [formProduct, setFormProduct] = useState<ProductDto | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ProductDto | null>(null);

  const archiveProduct = useArchiveProduct();
  const updateProduct = useUpdateProduct();
  const regenerateBarcode = useRegenerateBarcode();
  const removeFromCart = useCartStore((state) => state.remove);

  async function confirmArchive() {
    if (!archiveTarget) return;
    try {
      await archiveProduct.mutateAsync(archiveTarget.id);
      // Товар мог лежать в корзине: продать удалённое нельзя.
      removeFromCart(archiveTarget.id);
      toast.success(`${archiveTarget.nameRu} — ${t('archived')}`);
      setArchiveTarget(null);
      setFormOpen(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  async function restore(product: ProductDto) {
    try {
      await updateProduct.mutateAsync({ id: product.id, input: { archived: false } });
      toast.success(`${product.nameRu} — ${t('restoredFromArchive')}`);
      setFormOpen(false);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  async function regenerate(product: ProductDto) {
    try {
      const updated = await regenerateBarcode.mutateAsync(product.id);
      toast.success(updated.barcode);
      // Форма остаётся открытой и показывает новый код.
      setFormProduct(updated);
    } catch (error) {
      toast.error(describeError(error));
    }
  }

  const dialogs = (
    <>
      <ProductFormDialog
        product={formProduct}
        open={formOpen}
        onOpenChange={setFormOpen}
        onOpenExisting={setFormProduct}
        onArchive={setArchiveTarget}
        onRestore={(product) => void restore(product)}
        onRegenerate={(product) => void regenerate(product)}
      />
      <ConfirmArchiveDialog
        product={archiveTarget}
        busy={archiveProduct.isPending}
        onOpenChange={(open) => !open && setArchiveTarget(null)}
        onConfirm={() => void confirmArchive()}
      />
    </>
  );

  return {
    openNew: () => {
      setFormProduct(null);
      setFormOpen(true);
    },
    edit: (product) => {
      setFormProduct(product);
      setFormOpen(true);
    },
    archive: setArchiveTarget,
    dialogs,
  };
}
