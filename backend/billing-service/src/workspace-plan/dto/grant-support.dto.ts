import { IsIn } from 'class-validator';

export const SUPPORT_HOURS = [1, 24, 72] as const;

export class GrantSupportDto {
  @IsIn(SUPPORT_HOURS)
  hours!: (typeof SUPPORT_HOURS)[number];
}
