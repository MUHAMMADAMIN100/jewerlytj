import { Body, Controller, Delete, Get, HttpCode, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  loginSchema,
  pinLoginSchema,
  refreshSchema,
  setPinSchema,
  type LoginInput,
  type PinLoginInput,
  type RefreshInput,
  type SetPinInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, Public, type RequestUser } from '../common/auth.decorators';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  // Десять попыток в минуту: подбор пароля остаётся бессмысленным, но кассир,
  // который путает раскладку и опечатывается подряд, не оказывается заперт
  // перед очередью покупателей.
  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodValidationPipe(loginSchema)) body: LoginInput) {
    return this.authService.login(body.login, body.password);
  }

  @Public()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Post('pin')
  @HttpCode(200)
  loginWithPin(@Body(new ZodValidationPipe(pinLoginSchema)) body: PinLoginInput) {
    return this.authService.loginWithPin(body.userId, body.pin);
  }

  @Public()
  @Get('pin-candidates')
  pinCandidates() {
    return this.authService.pinCandidates();
  }

  @Public()
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput) {
    return this.authService.refresh(body.refreshToken);
  }

  @Public()
  @Post('logout')
  @HttpCode(204)
  async logout(@Body(new ZodValidationPipe(refreshSchema)) body: RefreshInput) {
    await this.authService.logout(body.refreshToken);
  }

  @Get('me')
  me(@CurrentUser() user: RequestUser) {
    return this.authService.me(user.id);
  }

  @Post('pin/set')
  @HttpCode(204)
  // Схема стоит на @Body, а не на методе через @UsePipes: иначе ею
  // проверялся бы и @CurrentUser, и запрос всегда отклонялся.
  async setPin(
    @CurrentUser() user: RequestUser,
    @Body(new ZodValidationPipe(setPinSchema)) body: SetPinInput,
  ) {
    await this.authService.setPin(user.id, body.pin);
  }

  @Delete('pin')
  @HttpCode(204)
  async clearPin(@CurrentUser() user: RequestUser) {
    await this.authService.clearPin(user.id);
  }
}
