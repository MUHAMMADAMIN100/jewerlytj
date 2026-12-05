import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  createPurchaseSchema,
  pageQuerySchema,
  type CreatePurchaseInput,
  type PageQuery,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, type RequestUser } from '../common/auth.decorators';
import { PurchasesService } from './purchases.service';

/**
 * Приход вносят владелец и кассир: кассир — с закупочной ценой из накладной.
 * Список приходов с ценами и суммами видят оба — так решил владелец.
 */
@Controller('purchases')
export class PurchasesController {
  constructor(private readonly purchasesService: PurchasesService) {}

  @Get()
  list(@Query(new ZodValidationPipe(pageQuerySchema)) paging?: PageQuery) {
    if (paging?.page) return this.purchasesService.listPage(paging.page, paging.pageSize);
    return this.purchasesService.list();
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.purchasesService.findById(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createPurchaseSchema)) body: CreatePurchaseInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.purchasesService.create(body, user.id, user.role);
  }
}
