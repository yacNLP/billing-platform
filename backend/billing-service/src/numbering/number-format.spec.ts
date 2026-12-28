import {
  assertFormat,
  defaultFormat,
  formatNumber,
  isAmbiguous,
  MAX_DIGITS,
  MAX_PREFIX_LENGTH,
} from './number-format';

const format = (prefix: string, hasYear = false, digits = 6) => ({
  prefix,
  hasYear,
  digits,
});

describe('number format', () => {
  it('writes the prefix, the year and the number', () => {
    expect(formatNumber(format('FA-', true, 4), 2026, 7)).toBe('FA-2026-0007');
    expect(formatNumber(format('FA-', false, 3), 2026, 12345)).toBe('FA-12345');
    expect(formatNumber(defaultFormat(12, 'CREDIT_NOTE'), 2026, 3)).toBe(
      'CN-12-000003',
    );
  });

  it('never exceeds what an electronic invoice accepts', () => {
    const longest = formatNumber(
      format('A'.repeat(MAX_PREFIX_LENGTH), true, MAX_DIGITS),
      2026,
      999_999_999,
    );
    expect(longest).toMatch(/^[A-Za-z0-9+\-_/]{1,35}$/);
  });

  it.each(['FA-', 'F', 'WEB/2-', 'AV-CLIENTS-', '3D-', 'DEMOLITION-'])(
    'accepts %s',
    (prefix) => {
      expect(() => assertFormat(format(prefix), 1)).not.toThrow();
    },
  );

  it.each([
    ['', 'characters'],
    ['fa-', 'characters'],
    ['FA.', 'characters'],
    ['FA 1-', 'characters'],
    ['-FA', 'characters'],
    ['É-', 'characters'],
    ['12-', 'at least one letter'],
    ['A'.repeat(16), 'characters'],
    ['FA1', 'end with a digit'],
    ['FA-2026-', 'year in the prefix'],
    ['DEMO-', 'sample data'],
    ['DEMO', 'sample data'],
  ])('refuses the prefix %s', (prefix, reason) => {
    expect(() => assertFormat(format(prefix), 1)).toThrow(reason);
  });

  it('refuses a first number longer than the format', () => {
    expect(() => assertFormat(format('FA-', false, 3), 999)).not.toThrow();
    expect(() => assertFormat(format('FA-', false, 3), 1000)).toThrow('digits');
  });

  it('tells the series that could be confused', () => {
    expect(isAmbiguous(format('FA-'), format('FA/'))).toBe(true);
    expect(isAmbiguous(format('FA-'), format('FA-', true, 4))).toBe(true);
    // The numbers INV-2026-000001 of both.
    expect(
      isAmbiguous(format('INV-', true), defaultFormat(2026, 'INVOICE')),
    ).toBe(true);
    expect(isAmbiguous(format('INV-', true), defaultFormat(5, 'INVOICE'))).toBe(
      false,
    );
    expect(isAmbiguous(format('FA-'), format('AV-'))).toBe(false);
  });
});
