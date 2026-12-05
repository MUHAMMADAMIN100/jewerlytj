import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put, Query } from '@nestjs/common';
import {
  orderInputSchema,
  orderQuerySchema,
  sellOrderSchema,
  type OrderInput,
  type OrderQuery,
  type SellOrderInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, Roles, type RequestUser } from '../common/auth.decorators';
import { OrdersService } from './orders.service';

/**
 * Заказы с сайта. Вносят, правят и продают владелец и кассир; удаляет
 * только владелец.
 */
@Controller('orders')
export class OrdersController {
  constructor(private readonly orders: OrdersService) {}

  @Get()
  list(@Query(new ZodValidationPipe(orderQuerySchema)) query: OrderQuery) {
    return this.orders.list(query);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string) {
    return this.orders.findById(id);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(orderInputSchema)) body: OrderInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.create(body, user);
  }

  @Put(':id')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(orderInputSchema)) body: OrderInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.update(id, body, user);
  }

  @Post(':id/cancel')
  @Roles('OWNER')
  cancel(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.orders.cancel(id, user);
  }

  @Post(':id/sell')
  sell(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(sellOrderSchema)) body: SellOrderInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.orders.sell(id, body, user);
  }
}
