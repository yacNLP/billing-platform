import { applyDecorators } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { ValidateBy } from 'class-validator';

const COUNTRIES = new Set(
  `AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL
  BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV
  CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD
  GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM
  IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK
  LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW
  MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR
  PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS
  ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY
  UZ VA VC VE VG VI VN VU WF WS YE YT ZA ZM ZW`.split(/\s+/),
);

/** The names of the countries in the two languages of the product. */
const COUNTRY_CODES = new Map(
  ['fr', 'en'].flatMap((locale) => {
    const names = new Intl.DisplayNames([locale], { type: 'region' });

    return [...COUNTRIES].map((code): [string, string] => [
      plainText(names.of(code) ?? code),
      code,
    ]);
  }),
);

/** The code of a country given by its code or its name, null when unknown. */
export function toCountryCode(value: string): string | null {
  const text = plainText(value);
  const code = text.toUpperCase();

  return COUNTRIES.has(code) ? code : (COUNTRY_CODES.get(text) ?? null);
}

/** Without accents nor punctuation. */
function plainText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[^\p{L}]/gu, '')
    .toLowerCase();
}

/** Nine digits, the last one being a check digit. Spaces are removed. */
export function IsSiren() {
  return applyDecorators(
    withoutSeparators(),
    isValid('isSiren', isSiren, '$property must be a SIREN of 9 digits'),
  );
}

/** An intra-community VAT number. The key of a French one is checked. */
export function IsVatNumber() {
  return applyDecorators(
    withoutSeparators(),
    isValid(
      'isVatNumber',
      isVatNumber,
      '$property must be a VAT number, like FR40303265045',
    ),
  );
}

export function IsCountryCode() {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string'
        ? (toCountryCode(value) ?? (value.trim() || null))
        : value,
    ),
    isValid(
      'isCountryCode',
      (value) => COUNTRIES.has(value),
      '$property must be the ISO code of a country, like FR',
    ),
  );
}

/** Checked with its key. Spaces are removed. */
export function IsIban() {
  return applyDecorators(
    withoutSeparators(),
    isValid(
      'isIban',
      isIban,
      '$property must be an IBAN, like FR76 3000 6000 0112 3456 7890 189',
    ),
  );
}

export function IsBic() {
  return applyDecorators(
    withoutSeparators(),
    isValid(
      'isBic',
      (value) => /^[A-Z]{6}[0-9A-Z]{2}([0-9A-Z]{3})?$/.test(value),
      '$property must be a BIC of 8 or 11 characters',
    ),
  );
}

/** An address in the directory of the platforms: a SIREN, maybe with a suffix. */
export function IsElectronicAddress() {
  return applyDecorators(
    Transform(({ value }: { value: unknown }) =>
      typeof value === 'string' ? value.trim() || null : value,
    ),
    isValid(
      'isElectronicAddress',
      (value) =>
        /^\d{9}[A-Za-z0-9\-_.]{0,116}$/.test(value) &&
        isSiren(value.slice(0, 9)),
      '$property must start with a SIREN of 9 digits',
    ),
  );
}

export function isSiren(value: string): boolean {
  if (!/^\d{9}$/.test(value)) {
    return false;
  }

  const sum = [...value].reduce((total, digit, index) => {
    const doubled = Number(digit) * (index % 2 === 1 ? 2 : 1);
    return total + (doubled > 9 ? doubled - 9 : doubled);
  }, 0);

  return sum % 10 === 0;
}

export function isIban(value: string): boolean {
  if (
    !/^[A-Z]{2}\d{2}[0-9A-Z]{11,30}$/.test(value) ||
    (value.startsWith('FR') && value.length !== 27)
  ) {
    return false;
  }

  // Letters count from 10 to 35, and the key makes the rest 1.
  const digits = [...value.slice(4), ...value.slice(0, 4)]
    .map((character) => parseInt(character, 36))
    .join('');

  return BigInt(digits) % 97n === 1n;
}

export function isVatNumber(value: string): boolean {
  const french = /^FR([0-9A-Z]{2})(\d{9})$/.exec(value);

  if (french) {
    const [, key, siren] = french;
    const expected = (12 + 3 * (Number(siren) % 97)) % 97;
    // A few keys contain letters, and follow another rule.
    return (
      isSiren(siren) && (/^\d{2}$/.test(key) ? Number(key) === expected : true)
    );
  }

  return /^(?!FR)[A-Z]{2}[0-9A-Z+*]{2,12}$/.test(value);
}

/** An empty text means that there is none. */
function withoutSeparators() {
  return Transform(({ value }: { value: unknown }) =>
    typeof value === 'string'
      ? value.replace(/[\s.-]/g, '').toUpperCase() || null
      : value,
  );
}

function isValid(
  name: string,
  check: (value: string) => boolean,
  message: string,
): PropertyDecorator {
  return ValidateBy(
    {
      name,
      validator: {
        validate: (value: unknown): boolean =>
          typeof value === 'string' && check(value),
      },
    },
    { message },
  );
}
