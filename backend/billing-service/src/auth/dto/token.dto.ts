import { Matches } from 'class-validator';

/** The secret of a link sent by email. */
export class TokenDto {
  @Matches(/^[a-f0-9]{64}$/, { message: 'Invalid link' })
  token!: string;
}
