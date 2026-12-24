import { RegularizationResolution } from '@prisma/client';
import { IsEnum, IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ResolveRegularizationDto {
  @IsEnum(RegularizationResolution)
  resolution!: RegularizationResolution;

  /** Kept in the history, as the decision changes what a customer owes. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  note!: string;
}
