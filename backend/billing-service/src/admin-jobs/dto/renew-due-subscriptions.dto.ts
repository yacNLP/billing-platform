import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class RenewDueSubscriptionsDto {
  /**
   * Of the renewal preview. Without it, subscriptions that missed several
   * periods are skipped.
   */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  catchUpConfirmation?: string;
}
