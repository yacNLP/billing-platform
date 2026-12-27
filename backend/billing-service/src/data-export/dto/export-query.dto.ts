import { OmitType } from '@nestjs/mapped-types';
import { IsOptional } from 'class-validator';
import { IsBusinessDate } from '../../common/validation/is-business-date.decorator';
import { InvoicesQueryDto } from '../../invoices/dto/invoices-query.dto';
import { PaymentsQueryDto } from '../../payments/dto/payments-query.dto';

const PAGING = ['page', 'pageSize'] as const;

/** The filters of the list, and the days of issue. Both are included. */
export class ExportInvoicesQueryDto extends OmitType(InvoicesQueryDto, PAGING) {
  @IsOptional()
  @IsBusinessDate()
  from?: string;

  @IsOptional()
  @IsBusinessDate()
  to?: string;
}

/** The filters of the list, and the days of payment. Both are included. */
export class ExportPaymentsQueryDto extends OmitType(PaymentsQueryDto, PAGING) {
  @IsOptional()
  @IsBusinessDate()
  from?: string;

  @IsOptional()
  @IsBusinessDate()
  to?: string;
}
