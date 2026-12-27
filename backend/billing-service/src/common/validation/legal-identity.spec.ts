import { isSiren, isVatNumber } from './legal-identity.decorator';

describe('legal identity', () => {
  it('checks the last digit of a SIREN', () => {
    expect(isSiren('732829320')).toBe(true);
    expect(isSiren('732829321')).toBe(false);
    expect(isSiren('73282932')).toBe(false);
  });

  it('checks the key of a French VAT number', () => {
    expect(isVatNumber('FR40303265045')).toBe(true);
    expect(isVatNumber('FR41303265045')).toBe(false);
    expect(isVatNumber('FR40303265046')).toBe(false);
    expect(isVatNumber('DE123456789')).toBe(true);
    expect(isVatNumber('123456789')).toBe(false);
  });
});
