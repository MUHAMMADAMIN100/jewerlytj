import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  adjustStockSchema,
  createProductSchema,
  photoEmbeddingSchema,
  productPhotoSchema,
  productQuerySchema,
  updateProductSchema,
  type AdjustStockInput,
  type CreateProductInput,
  type PhotoEmbeddingInput,
  type ProductPhotoInput,
  type ProductQuery,
  type UpdateProductInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, Roles, type RequestUser } from '../common/auth.decorators';
import { ProductsService } from './products.service';

@Controller('products')
export class ProductsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(productQuerySchema)) query: ProductQuery,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.list(query, user.role);
  }

  @Get('low-stock')
  lowStock(@CurrentUser() user: RequestUser) {
    return this.productsService.lowStock(user.role);
  }

  /** Сколько товаров нет в наличии — для меню. Объявлено до :id. */
  @Get('out-of-stock/count')
  outOfStockCount() {
    return this.productsService.outOfStockCount();
  }

  // Объявлен до маршрута с :id, иначе «barcode» будет разобран как параметр.
  @Get('barcode/:barcode')
  findByBarcode(@Param('barcode') barcode: string, @CurrentUser() user: RequestUser) {
    return this.productsService.findByBarcode(barcode, user.role);
  }

  /** Отпечатки фото для распознавания. Объявлено до :id — иначе уйдёт в разбор UUID. */
  @Get('photo-index')
  photoIndex() {
    return this.productsService.photoIndex();
  }

  @Put('photos/:photoId/embedding')
  @HttpCode(204)
  setEmbedding(
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @Body(new ZodValidationPipe(photoEmbeddingSchema)) body: PhotoEmbeddingInput,
  ) {
    return this.productsService.setEmbedding(photoId, body);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.productsService.findById(id, user.role);
  }

  @Get(':id/movements')
  @Roles('OWNER')
  movements(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.movements(id);
  }

  /**
   * Новый товар заводят владелец и кассир. Кассир — из прихода, когда
   * пришла модель, которой ещё нет в базе: остаток ему даёт сам приход.
   */
  @Post()
  create(
    @Body(new ZodValidationPipe(createProductSchema)) body: CreateProductInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.create(body, user.id, user.role);
  }

  @Patch(':id')
  @Roles('OWNER')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updateProductSchema)) body: UpdateProductInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.update(id, body, user.id);
  }

  @Post(':id/regenerate-barcode')
  @Roles('OWNER')
  regenerateBarcode(@Param('id', ParseUUIDPipe) id: string) {
    return this.productsService.regenerateBarcode(id);
  }

  @Post('adjust-stock')
  @Roles('OWNER')
  adjustStock(
    @Body(new ZodValidationPipe(adjustStockSchema)) body: AdjustStockInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.adjustStock(body, user.id);
  }

  /** Фото добавляют и владелец, и кассир: так каталог наполняется быстрее. */
  @Post(':id/photos')
  addPhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(productPhotoSchema)) body: ProductPhotoInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.addPhoto(id, body, user.role);
  }

  @Delete(':id/photos/:photoId')
  removePhoto(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('photoId', ParseUUIDPipe) photoId: string,
    @CurrentUser() user: RequestUser,
  ) {
    return this.productsService.removePhoto(id, photoId, user.role);
  }

  @Delete(':id')
  @Roles('OWNER')
  @HttpCode(204)
  async archive(@Param('id', ParseUUIDPipe) id: string) {
    await this.productsService.archive(id);
  }
}
