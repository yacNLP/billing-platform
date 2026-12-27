import {
  isIban,
  isSiren,
  isVatNumber,
  toCountryCode,
} from './legal-identity.decorator';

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

  it('checks the key of an IBAN, and the length of a French one', () => {
    expect(isIban('FR7630006000011234567890189')).toBe(true);
    expect(isIban('FR7630006000011234567890188')).toBe(false);
    expect(isIban('FR763000600001123456789018')).toBe(false);
    expect(isIban('DE89370400440532013000')).toBe(true);
  });

  it('knows a country by its code or its name in both languages', () => {
    expect(toCountryCode('fr')).toBe('FR');
    expect(toCountryCode(' France ')).toBe('FR');
    expect(toCountryCode('Belgique')).toBe('BE');
    expect(toCountryCode('Côte d’Ivoire')).toBe('CI');
    expect(toCountryCode('United States')).toBe('US');
    expect(toCountryCode('Atlantis')).toBeNull();
    expect(toCountryCode('')).toBeNull();
  });
});
