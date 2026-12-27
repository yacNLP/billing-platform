import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsIn } from 'class-validator';
import { CURRENCIES } from '../currencies';
import { toCurrencyISO } from '../transformers/transformers';

export function IsCurrency() {
  return applyDecorators(
    Transform(toCurrencyISO),
    IsIn(CURRENCIES, {
      message: '$property must be the ISO code of a currency, like EUR',
    }),
  );
}
