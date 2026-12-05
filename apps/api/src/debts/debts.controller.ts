import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import {
  debtQuerySchema,
  repayDebtSchema,
  type DebtQuery,
  type RepayDebtInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, type RequestUser } from '../common/auth.decorators';
import { DebtsService } from './debts.service';

/**
 * Долги видят и гасят и кассир, и владелец: должник приходит к любой кассе.
 */
@Controller('debts')
export class DebtsController {
  constructor(private readonly debts: DebtsService) {}

  @Get()
  list(@Query(new ZodValidationPipe(debtQuerySchema)) query: DebtQuery) {
    return this.debts.list(query);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.debts.findById(id, user.role);
  }

  @Post(':id/payments')
  repay(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(repayDebtSchema)) body: RepayDebtInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.debts.repay(id, body, user);
  }
}
