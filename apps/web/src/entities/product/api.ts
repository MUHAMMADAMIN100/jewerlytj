import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AdjustStockInput,
  CategoryDto,
  CategoryInput,
  CategoryStockDto,
  CreateProductInput,
  OutOfStockCountDto,
  PhotoIndexEntry,
  ProductDto,
  ProductPhotoInput,
  StockMovementDto,
  UpdateProductInput,
} from '@chrono/shared';
import { api, apiUrl } from '@/shared/api/client';

export const productKeys = {
  all: ['products'] as const,
  list: (
    search: string,
    categoryId: string | null,
    includeArchived: boolean,
    lowStockOnly: boolean,
  ) => ['products', 'list', search, categoryId, includeArchived, lowStockOnly] as const,
  detail: (id: string) => ['products', 'detail', id] as const,
  movements: (id: string) => ['products', 'movements', id] as const,
  lowStock: ['products', 'low-stock'] as const,
  /** Раздел «Нет в наличии»: и список, и число в меню. */
  outOfStock: ['products', 'out-of-stock'] as const,
  outOfStockList: ['products', 'out-of-stock', 'list'] as const,
  outOfStockCount: ['products', 'out-of-stock', 'count'] as const,
};

export const categoryKeys = {
  all: ['categories'] as const,
  stock: ['categories', 'stock'] as const,
};

function buildQuery(params: Record<string, string | number | boolean | null | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return query ? `?${query}` : '';
}

export function useProducts(options: {
  search?: string;
  categoryId?: string | null;
  includeArchived?: boolean;
  lowStockOnly?: boolean;
}) {
  const search = options.search?.trim() ?? '';
  const categoryId = options.categoryId ?? null;
  const includeArchived = options.includeArchived ?? false;
  const lowStockOnly = options.lowStockOnly ?? false;

  return useQuery({
    queryKey: productKeys.list(search, categoryId, includeArchived, lowStockOnly),
    queryFn: ({ signal }) =>
      api.get<ProductDto[]>(
        `/products${buildQuery({
          search,
          categoryId,
          // Выключенные флаги не передаются вовсе: так адрес короче, а
          // значение по умолчанию на сервере то же самое.
          includeArchived: includeArchived || undefined,
          lowStockOnly: lowStockOnly || undefined,
          limit: 500,
        })}`,
        signal,
      ),
    // Прошлый список остаётся на экране, пока грузится новый поисковый
    // запрос: без этого каталог мигает пустотой на каждую букву.
    placeholderData: (previous) => previous,
  });
}

export function useProduct(id: string | null) {
  return useQuery({
    queryKey: productKeys.detail(id ?? ''),
    queryFn: ({ signal }) => api.get<ProductDto>(`/products/${id}`, signal),
    enabled: Boolean(id),
    staleTime: Infinity,
  });
}

export function useProductMovements(id: string | null) {
  return useQuery({
    queryKey: productKeys.movements(id ?? ''),
    queryFn: ({ signal }) => api.get<StockMovementDto[]>(`/products/${id}/movements`, signal),
    enabled: Boolean(id),
  });
}

/**
 * Все товары, которых нет в наличии. Их немного, поэтому поиск и категория
 * считаются на месте, без запроса на каждую букву.
 */
export function useOutOfStockProducts() {
  return useQuery({
    queryKey: productKeys.outOfStockList,
    queryFn: ({ signal }) =>
      api.get<ProductDto[]>('/products?outOfStockOnly=true&limit=500', signal),
  });
}

/** Сколько товаров нет в наличии — число рядом с разделом в меню. */
export function useOutOfStockCount(enabled = true) {
  return useQuery({
    queryKey: productKeys.outOfStockCount,
    queryFn: ({ signal }) => api.get<OutOfStockCountDto>('/products/out-of-stock/count', signal),
    enabled,
  });
}

export function useLowStockProducts() {
  return useQuery({
    queryKey: productKeys.lowStock,
    queryFn: ({ signal }) => api.get<ProductDto[]>('/products/low-stock', signal),
    staleTime: Infinity,
  });
}

export function useCategories() {
  return useQuery({
    queryKey: categoryKeys.all,
    queryFn: ({ signal }) => api.get<CategoryDto[]>('/categories', signal),
    staleTime: Infinity,
  });
}

/**
 * Сколько товаров в каждой категории и сколько их штук осталось. Меняется с
 * каждой продажей, поэтому, в отличие от списка категорий, перечитывается по
 * событиям склада (см. useRealtimeSync).
 */
export function useCategoryStock() {
  return useQuery({
    queryKey: categoryKeys.stock,
    queryFn: ({ signal }) => api.get<CategoryStockDto[]>('/categories/stock', signal),
  });
}

/** Ищет товар по штрихкоду. Разовый запрос, кэшировать нечего. */
export function findProductByBarcode(barcode: string): Promise<ProductDto> {
  return api.get<ProductDto>(`/products/barcode/${encodeURIComponent(barcode)}`);
}

export function useCreateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: CreateProductInput) => api.post<ProductDto>('/products', input),
    onSuccess: (product) => {
      // Ответ кладётся в кэш сразу: карточка открывается без второго запроса.
      queryClient.setQueryData(productKeys.detail(product.id), product);
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useUpdateProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateProductInput }) =>
      api.patch<ProductDto>(`/products/${id}`, input),

    // Правка применяется на экране мгновенно, ещё до ответа сервера.
    onMutate: async ({ id, input }) => {
      await queryClient.cancelQueries({ queryKey: productKeys.detail(id) });
      const previous = queryClient.getQueryData<ProductDto>(productKeys.detail(id));

      if (previous) {
        queryClient.setQueryData<ProductDto>(productKeys.detail(id), { ...previous, ...input });
      }

      return { previous };
    },

    onError: (_error, { id }, context) => {
      if (context?.previous) {
        queryClient.setQueryData(productKeys.detail(id), context.previous);
      }
    },

    onSuccess: (product) => {
      queryClient.setQueryData(productKeys.detail(product.id), product);
    },

    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useArchiveProduct() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/products/${id}`),
    onSettled: () => queryClient.invalidateQueries({ queryKey: productKeys.all }),
  });
}

/** Адрес фото товара: копия для списков или полный кадр. */
export function photoUrl(photoId: string, size: 'thumb' | 'full' = 'thumb'): string {
  return apiUrl(`/photos/${photoId}${size === 'thumb' ? '/thumb' : ''}`);
}

/** После изменения фото карточка и списки перечитываются: обложка сменилась. */
function useAfterPhotoChange() {
  const queryClient = useQueryClient();
  return (product: ProductDto) => {
    queryClient.setQueryData(productKeys.detail(product.id), product);
    void queryClient.invalidateQueries({ queryKey: productKeys.all });
  };
}

export function useAddProductPhoto() {
  const afterChange = useAfterPhotoChange();
  return useMutation({
    mutationFn: ({ productId, ...input }: ProductPhotoInput & { productId: string }) =>
      api.post<ProductDto>(`/products/${productId}/photos`, input),
    onSuccess: afterChange,
  });
}

export function useRemoveProductPhoto() {
  const afterChange = useAfterPhotoChange();
  return useMutation({
    mutationFn: ({ productId, photoId }: { productId: string; photoId: string }) =>
      api.delete<ProductDto>(`/products/${productId}/photos/${photoId}`),
    onSuccess: afterChange,
  });
}

/** Отпечатки фото товаров — свежие на каждое распознавание. */
export function fetchPhotoIndex(): Promise<PhotoIndexEntry[]> {
  return api.get<PhotoIndexEntry[]>('/products/photo-index');
}

export function saveEmbedding(photoId: string, embedding: string, embeddingModel: string) {
  return api.put<void>(`/products/photos/${photoId}/embedding`, { embedding, embeddingModel });
}

export function useRegenerateBarcode() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.post<ProductDto>(`/products/${id}/regenerate-barcode`),
    onSuccess: (product) => {
      queryClient.setQueryData(productKeys.detail(product.id), product);
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useAdjustStock() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: AdjustStockInput) => api.post<ProductDto>('/products/adjust-stock', input),
    onSuccess: (product) => {
      queryClient.setQueryData(productKeys.detail(product.id), product);
      void queryClient.invalidateQueries({ queryKey: productKeys.movements(product.id) });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}

export function useSaveCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ id, input }: { id?: string; input: CategoryInput }) =>
      id
        ? api.patch<CategoryDto>(`/categories/${id}`, input)
        : api.post<CategoryDto>('/categories', input),
    onSettled: () => queryClient.invalidateQueries({ queryKey: categoryKeys.all }),
  });
}

export function useDeleteCategory() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api.delete<void>(`/categories/${id}`),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: categoryKeys.all });
      void queryClient.invalidateQueries({ queryKey: productKeys.all });
    },
  });
}
