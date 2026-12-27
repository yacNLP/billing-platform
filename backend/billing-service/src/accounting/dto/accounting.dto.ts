import { Transform } from 'class-transformer';
import { IsIn, IsISO8601, Matches } from 'class-validator';
import { FILE_FORMATS, type FileFormat } from '../journal-file';

const DAY = /^20\d\d-\d\d-\d\d$/;

/** Whole days in UTC, both included. */
export class AccountingPeriodDto {
  @Matches(DAY, { message: 'from must be a day such as 2027-01-31' })
  @IsISO8601({ strict: true })
  from!: string;

  @Matches(DAY, { message: 'to must be a day such as 2027-01-31' })
  @IsISO8601({ strict: true })
  to!: string;
}

export class CreateAccountingExportDto extends AccountingPeriodDto {
  @IsIn(FILE_FORMATS)
  format!: FileFormat;
}

function IsCode(min: number, max: number): PropertyDecorator {
  return (target, property) => {
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim().toUpperCase() : value,
    )(target, property);
    Matches(new RegExp(`^[0-9A-Z]{${min},${max}}$`), {
      message: `$property must have ${min} to ${max} letters or digits`,
    })(target, property);
  };
}

export class UpdateAccountingSettingsDto {
  @IsCode(1, 6)
  salesJournal!: string;

  @IsCode(1, 6)
  bankJournal!: string;

  @IsCode(3, 20)
  customersAccount!: string;

  @IsCode(3, 20)
  salesAccount!: string;

  @IsCode(3, 20)
  salesAbroadAccount!: string;

  @IsCode(3, 20)
  taxAccount!: string;

  @IsCode(3, 20)
  bankAccount!: string;

  @IsCode(3, 20)
  onlinePaymentsAccount!: string;

  @IsCode(3, 20)
  feesAccount!: string;
}
