import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import {
  closeShiftSchema,
  openShiftSchema,
  type CloseShiftInput,
  type OpenShiftInput,
} from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, type RequestUser } from '../common/auth.decorators';
import { ShiftsService } from './shifts.service';

@Controller('shifts')
export class ShiftsController {
  constructor(private readonly shiftsService: ShiftsService) {}

  @Get('current')
  current(@CurrentUser() user: RequestUser) {
    return this.shiftsService.current(user.id, user.role);
  }

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.shiftsService.list(user);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.shiftsService.findById(id, user);
  }

  @Post('open')
  open(
    @Body(new ZodValidationPipe(openShiftSchema)) body: OpenShiftInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.shiftsService.open(user.id, body.openingCash, user.role);
  }

  @Post('close')
  close(
    @Body(new ZodValidationPipe(closeShiftSchema)) body: CloseShiftInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.shiftsService.close(user.id, body.countedCash, body.note, user.role);
  }
}
