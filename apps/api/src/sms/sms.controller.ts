import { Body, Controller, Get, Post, Put } from '@nestjs/common';
import {
  smsTestSchema,
  updateSmsSettingsSchema,
  type SmsTestInput,
  type UpdateSmsSettingsInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Roles } from '../common/auth.decorators';
import { SmsService } from './sms.service';

/** Раздел «СМС» в настройках — только владельцу: смс стоят денег. */
@Controller('sms')
@Roles('OWNER')
export class SmsController {
  constructor(private readonly sms: SmsService) {}

  @Get('status')
  status() {
    return this.sms.status();
  }

  @Put('settings')
  updateSettings(
    @Body(new ZodValidationPipe(updateSmsSettingsSchema)) body: UpdateSmsSettingsInput,
  ) {
    return this.sms.updateSettings(body);
  }

  @Post('test')
  sendTest(@Body(new ZodValidationPipe(smsTestSchema)) body: SmsTestInput) {
    return this.sms.sendTest(body);
  }
}
