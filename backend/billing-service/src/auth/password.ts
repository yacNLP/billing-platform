import * as bcrypt from 'bcrypt';
import { randomBytes } from 'crypto';

const ROUNDS = 10;

// Compared against when the account is unknown, so that a refusal takes the same
// time whether or not it exists.
const UNKNOWN_ACCOUNT_HASH = bcrypt.hashSync(
  randomBytes(32).toString('hex'),
  ROUNDS,
);

export function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, ROUNDS);
}

export function isPasswordValid(
  password: string,
  hash: string | undefined,
): Promise<boolean> {
  return bcrypt.compare(password, hash ?? UNKNOWN_ACCOUNT_HASH);
}
