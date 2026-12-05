import { Module } from '@nestjs/common';
import { PaymentChannelsController } from './payment-channels.controller';
import { PaymentChannelsService } from './payment-channels.service';

@Module({
  controllers: [PaymentChannelsController],
  providers: [PaymentChannelsService],
  exports: [PaymentChannelsService],
})
export class PaymentChannelsModule {}
