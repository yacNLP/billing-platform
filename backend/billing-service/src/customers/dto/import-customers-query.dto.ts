import { IsIn } from 'class-validator';

export class ImportCustomersQueryDto {
  /** "true" only tells what the import would do. */
  @IsIn(['true', 'false'])
  dryRun!: 'true' | 'false';
}
