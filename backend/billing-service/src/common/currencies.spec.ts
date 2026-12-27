import { CURRENCIES, formatMoney } from './currencies';

describe('currencies', () => {
  it('lists each currency once', () => {
    expect(new Set(CURRENCIES).size).toBe(CURRENCIES.length);
    expect(CURRENCIES.every((code) => /^[A-Z]{3}$/.test(code))).toBe(true);
    expect(CURRENCIES).not.toContain('ZZZ');
  });

  it.each([
    [4900, 'EUR', '49.00 EUR'],
    [4900, 'JPY', '4900 JPY'],
    [4900, 'KWD', '4.900 KWD'],
  ])('formats %d %s', (amount, currency, expected) => {
    expect(formatMoney(amount, currency)).toBe(expected);
  });
});
