import { Module } from '@nestjs/common';
import { ShiftsModule } from '../shifts/shifts.module';
import { ExpenseCategoriesController, ExpensesController } from './expenses.controller';
import { ExpensesService } from './expenses.service';

@Module({
  imports: [ShiftsModule],
  controllers: [ExpensesController, ExpenseCategoriesController],
  providers: [ExpensesService],
})
export class ExpensesModule {}
