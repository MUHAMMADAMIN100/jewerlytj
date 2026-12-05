import { Module } from '@nestjs/common';
import { DebtsModule } from '../debts/debts.module';
import { PaymentChannelsModule } from '../payment-channels/payment-channels.module';
import { ShiftsModule } from '../shifts/shifts.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';

@Module({
  imports: [ShiftsModule, PaymentChannelsModule, DebtsModule],
  controllers: [SalesController],
  providers: [SalesService],
  exports: [SalesService],
})
export class SalesModule {}
