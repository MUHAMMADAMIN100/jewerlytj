import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import {
  createSaleSchema,
  pageQuerySchema,
  salesPaymentFilterSchema,
  salesPeriodSchema,
  type CreateSaleInput,
  type PageQuery,
  type SalesPaymentFilter,
  type SalesPeriodQuery,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, Roles, type RequestUser } from '../common/auth.decorators';
import { SalesService } from './sales.service';

@Controller('sales')
export class SalesController {
  constructor(private readonly salesService: SalesService) {}

  /**
   * История продаж. С номером страницы — страница по 10 и сколько чеков
   * всего; без него — список целиком, как его ждут окна отчётов.
   */
  @Get()
  list(
    @CurrentUser() user: RequestUser,
    @Query('shiftId') shiftId?: string,
    @Query('search') search?: string,
    @Query(new ZodValidationPipe(salesPeriodSchema)) period?: SalesPeriodQuery,
    @Query(new ZodValidationPipe(salesPaymentFilterSchema)) payment?: SalesPaymentFilter,
    @Query(new ZodValidationPipe(pageQuerySchema)) paging?: PageQuery,
  ) {
    const filter = { shiftId, search, ...period, ...payment };
    if (paging?.page) {
      return this.salesService.listPage(user, filter, paging.page, paging.pageSize);
    }
    return this.salesService.list(user, filter);
  }

  /** Сколько чеков под теми же фильтрами и на какую сумму — над списком. */
  @Get('summary')
  summary(
    @CurrentUser() user: RequestUser,
    @Query('search') search?: string,
    @Query(new ZodValidationPipe(salesPeriodSchema)) period?: SalesPeriodQuery,
    @Query(new ZodValidationPipe(salesPaymentFilterSchema)) payment?: SalesPaymentFilter,
  ) {
    return this.salesService.summary(user, { search, ...period, ...payment });
  }

  // Поиск по номеру чека объявлен до :id, иначе «number» уйдёт в разбор UUID.
  @Get('number/:number')
  findByNumber(@Param('number', ParseIntPipe) number: number, @CurrentUser() user: RequestUser) {
    return this.salesService.findByNumber(number, user.role);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.salesService.findById(id, user.role);
  }

  /** Удалить чек: только владелец. Чек остаётся в истории с отметкой. */
  @Post(':id/cancel')
  @Roles('OWNER')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.salesService.cancel(id, user);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createSaleSchema)) body: CreateSaleInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.salesService.create(body, user);
  }
}
