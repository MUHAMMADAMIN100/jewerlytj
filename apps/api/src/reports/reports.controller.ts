import { Controller, Get, Query } from '@nestjs/common';
import { reportQuerySchema, type ReportQuery } from '@chrono/shared';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { Roles } from '../common/auth.decorators';
import { ReportsService } from './reports.service';

@Controller('reports')
@Roles('OWNER')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('summary')
  summary(@Query(new ZodValidationPipe(reportQuerySchema)) query: ReportQuery) {
    return this.reportsService.summary(query);
  }

  @Get('daily')
  daily(@Query(new ZodValidationPipe(reportQuerySchema)) query: ReportQuery) {
    return this.reportsService.daily(query);
  }

  @Get('top-products')
  topProducts(@Query(new ZodValidationPipe(reportQuerySchema)) query: ReportQuery) {
    return this.reportsService.topProducts(query);
  }

  @Get('cashiers')
  cashiers(@Query(new ZodValidationPipe(reportQuerySchema)) query: ReportQuery) {
    return this.reportsService.cashierStats(query);
  }
}
