import { IsInt, Min } from 'class-validator';

export class PlanCheckoutDto {
  @IsInt()
  @Min(1)
  offerId!: number;
}
