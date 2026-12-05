import { Module } from '@nestjs/common';
import { PaymentChannelsModule } from '../payment-channels/payment-channels.module';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  imports: [PaymentChannelsModule],
  controllers: [ReportsController],
  providers: [ReportsService],
})
export class ReportsModule {}
