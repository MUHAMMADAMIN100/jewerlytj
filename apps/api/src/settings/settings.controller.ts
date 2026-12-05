import { Body, Controller, Get, Put } from '@nestjs/common';
import { updateSettingsSchema, type UpdateSettingsInput } from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Roles } from '../common/auth.decorators';
import { SettingsService } from './settings.service';

@Controller('settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  // Настройки читают все: кассиру нужны шапка чека и его лимит скидки.
  @Get()
  get() {
    return this.settingsService.get();
  }

  @Put()
  @Roles('OWNER')
  update(@Body(new ZodValidationPipe(updateSettingsSchema)) body: UpdateSettingsInput) {
    return this.settingsService.update(body);
  }
}
