import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { createReturnSchema, type CreateReturnInput } from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { CurrentUser, type RequestUser } from '../common/auth.decorators';
import { ReturnsService } from './returns.service';

@Controller('returns')
export class ReturnsController {
  constructor(private readonly returnsService: ReturnsService) {}

  @Get()
  list(@CurrentUser() user: RequestUser) {
    return this.returnsService.list(user);
  }

  @Get(':id')
  findById(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: RequestUser) {
    return this.returnsService.findById(id, user);
  }

  @Post()
  create(
    @Body(new ZodValidationPipe(createReturnSchema)) body: CreateReturnInput,
    @CurrentUser() user: RequestUser,
  ) {
    return this.returnsService.create(body, user);
  }
}
