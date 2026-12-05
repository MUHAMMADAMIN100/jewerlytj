import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import { Public } from '../common/auth.decorators';
import { SmsService } from './sms.service';

/**
 * Уведомления payom о доставке смс. Открыты без входа — payom не знает наших
 * токенов, — но адрес содержит секрет, выведенный из токена payom.
 */
@Public()
@SkipThrottle()
@Controller('sms/webhook')
export class SmsWebhookController {
  constructor(private readonly sms: SmsService) {}

  @Post(':key')
  @HttpCode(200)
  receive(@Param('key') key: string, @Body() body: unknown) {
    return this.sms.handleWebhook(key, body);
  }
}
