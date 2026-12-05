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
} from '@nestjs/common';
import { categorySchema, type CategoryInput } from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Roles } from '../common/auth.decorators';
import { CategoriesService } from './categories.service';

@Controller('categories')
export class CategoriesController {
  constructor(private readonly categoriesService: CategoriesService) {}

  @Get()
  list() {
    return this.categoriesService.list();
  }

  /** Товаров и штук на складе по категориям — для «Товаров». */
  @Get('stock')
  stock() {
    return this.categoriesService.stock();
  }

  /** Категорию создаёт и кассир — заводя в приходе модель нового бренда. */
  @Post()
  create(@Body(new ZodValidationPipe(categorySchema)) body: CategoryInput) {
    return this.categoriesService.create(body);
  }

  @Patch(':id')
  @Roles('OWNER')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(categorySchema)) body: CategoryInput,
  ) {
    return this.categoriesService.update(id, body);
  }

  @Delete(':id')
  @Roles('OWNER')
  @HttpCode(204)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    await this.categoriesService.remove(id);
  }
}
