import { Module } from '@nestjs/common';
import { DebtsModule } from '../debts/debts.module';
import { ShiftsModule } from '../shifts/shifts.module';
import { ReturnsController } from './returns.controller';
import { ReturnsService } from './returns.service';

@Module({
  imports: [DebtsModule, ShiftsModule],
  controllers: [ReturnsController],
  providers: [ReturnsService],
})
export class ReturnsModule {}
