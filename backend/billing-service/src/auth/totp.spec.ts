import { createTotpSecret, findTotpStep, toBase32, totpCode } from './totp';

/** The secret and the times of the appendix B of the RFC 6238. */
const SECRET = toBase32(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it.each([
    [59, '287082'],
    [1111111109, '081804'],
    [1111111111, '050471'],
    [1234567890, '005924'],
    [2000000000, '279037'],
    [20000000000, '353130'],
  ])('gives the code of the RFC at %i', (seconds, code) => {
    expect(totpCode(SECRET, Math.floor(seconds / 30))).toBe(code);
    expect(findTotpStep(SECRET, code, seconds * 1000)).toBe(
      Math.floor(seconds / 30),
    );
  });

  it('accepts a phone 30 seconds late or early, not more', () => {
    const at = 1234567890_000;
    const code = totpCode(SECRET, Math.floor(1234567890 / 30));

    expect(findTotpStep(SECRET, code, at - 30_000)).not.toBeNull();
    expect(findTotpStep(SECRET, code, at + 30_000)).not.toBeNull();
    expect(findTotpStep(SECRET, code, at - 60_000)).toBeNull();
    expect(findTotpStep(SECRET, code, at + 60_000)).toBeNull();
  });

  it('refuses what is not a code', () => {
    for (const code of ['', '1', '1234567', 'abcdef', 'é12345']) {
      expect(findTotpStep(SECRET, code, 59_000)).toBeNull();
    }
  });

  it('writes a secret that the applications read', () => {
    expect(toBase32(Buffer.from('Hello!'))).toBe('JBSWY3DPEE');
    expect(createTotpSecret()).toMatch(/^[A-Z2-7]{32}$/);
    expect(createTotpSecret()).not.toBe(createTotpSecret());
  });
});
