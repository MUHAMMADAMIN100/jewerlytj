import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  paymentChannelSchema,
  updatePaymentChannelSchema,
  type PaymentChannelInput,
  type UpdatePaymentChannelInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Roles } from '../common/auth.decorators';
import { PaymentChannelsService } from './payment-channels.service';

/**
 * Изменения возвращают весь справочник: он маленький, а владельцу сразу
 * видно итоговый порядок и состояние.
 */
@Controller('payment-channels')
export class PaymentChannelsController {
  constructor(private readonly channels: PaymentChannelsService) {}

  // Список читают все: касса показывает по нему кнопки способов.
  @Get()
  list() {
    return this.channels.list();
  }

  @Post()
  @Roles('OWNER')
  create(@Body(new ZodValidationPipe(paymentChannelSchema)) body: PaymentChannelInput) {
    return this.channels.create(body);
  }

  @Patch(':id')
  @Roles('OWNER')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(updatePaymentChannelSchema)) body: UpdatePaymentChannelInput,
  ) {
    return this.channels.update(id, body);
  }

  @Delete(':id')
  @Roles('OWNER')
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.channels.remove(id);
  }
}
