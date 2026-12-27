import { IsString } from 'class-validator';

export class AnonymizeCustomerDto {
  /** The current email of the customer, typed again: it cannot be undone. */
  @IsString()
  email!: string;
}
