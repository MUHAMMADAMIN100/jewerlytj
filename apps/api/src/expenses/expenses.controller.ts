import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import {
  expenseCategoryInputSchema,
  expenseInputSchema,
  expenseQuerySchema,
  expenseUpdateSchema,
  type ExpenseCategoryInput,
  type ExpenseInput,
  type ExpenseQuery,
  type ExpenseUpdateInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, Roles, type RequestUser } from '../common/auth.decorators';
import { ExpensesService } from './expenses.service';

/**
 * Расходы магазина. Записывают владелец и кассир; кассир видит только свои.
 * Правит и удаляет только владелец.
 */
@Controller('expenses')
export class ExpensesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list(
    @Query(new ZodValidationPipe(expenseQuerySchema)) query: ExpenseQuery,
    @CurrentUser() user: RequestUser,
  ) {
    return this.expenses.list(query, user);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(expenseInputSchema)) body: ExpenseInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.expenses.create(body, user);
  }

  @Put(':id')
  @Roles('OWNER')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(expenseUpdateSchema)) body: ExpenseUpdateInput,
  ) {
    return this.expenses.update(id, body);
  }

  @Delete(':id')
  @Roles('OWNER')
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.expenses.remove(id, user);
  }
}

/** Статьи расходов: список нужен обоим, свою статью добавляет владелец. */
@Controller('expense-categories')
export class ExpenseCategoriesController {
  constructor(private readonly expenses: ExpensesService) {}

  @Get()
  list() {
    return this.expenses.categories();
  }

  @Post()
  @Roles('OWNER')
  create(@Body(new ZodValidationPipe(expenseCategoryInputSchema)) body: ExpenseCategoryInput) {
    return this.expenses.createCategory(body);
  }
}
