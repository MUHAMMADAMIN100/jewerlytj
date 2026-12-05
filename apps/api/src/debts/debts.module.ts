import { Module } from '@nestjs/common';
import { PaymentChannelsModule } from '../payment-channels/payment-channels.module';
import { ShiftsModule } from '../shifts/shifts.module';
import { DebtsController } from './debts.controller';
import { DebtsService } from './debts.service';

@Module({
  imports: [ShiftsModule, PaymentChannelsModule],
  controllers: [DebtsController],
  providers: [DebtsService],
  exports: [DebtsService],
})
export class DebtsModule {}
