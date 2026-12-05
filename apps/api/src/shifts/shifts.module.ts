import { Module } from '@nestjs/common';
import { PaymentChannelsModule } from '../payment-channels/payment-channels.module';
import { ShiftsController } from './shifts.controller';
import { ShiftsService } from './shifts.service';

@Module({
  imports: [PaymentChannelsModule],
  controllers: [ShiftsController],
  providers: [ShiftsService],
  exports: [ShiftsService],
})
export class ShiftsModule {}
