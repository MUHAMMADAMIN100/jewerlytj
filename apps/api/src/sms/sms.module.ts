import { Global, Module } from '@nestjs/common';
import { PayomClient } from './payom.client';
import { SmsController } from './sms.controller';
import { SmsWebhookController } from './sms-webhook.controller';
import { SmsService } from './sms.service';

/** Смс-чеки нужны и продаже на кассе, и продаже заказа с сайта. */
@Global()
@Module({
  controllers: [SmsController, SmsWebhookController],
  providers: [PayomClient, SmsService],
  exports: [SmsService],
})
export class SmsModule {}
