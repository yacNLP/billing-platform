/** Currencies in circulation (ISO 4217), without funds, metals and test codes. */
export const CURRENCIES: string[] =
  `AED AFN ALL AMD AOA ARS AUD AWG AZN BAM BBD BDT BHD BIF BMD BND BOB BRL BSD
  BTN BWP BYN BZD CAD CDF CHF CLP CNY COP CRC CUP CVE CZK DJF DKK DOP DZD EGP
  ERN ETB EUR FJD FKP GBP GEL GHS GIP GMD GNF GTQ GYD HKD HNL HTG HUF IDR ILS
  INR IQD IRR ISK JMD JOD JPY KES KGS KHR KMF KPW KRW KWD KYD KZT LAK LBP LKR
  LRD LSL LYD MAD MDL MGA MKD MMK MNT MOP MRU MUR MVR MWK MXN MYR MZN NAD NGN
  NIO NOK NPR NZD OMR PAB PEN PGK PHP PKR PLN PYG QAR RON RSD RUB RWF SAR SBD
  SCR SDG SEK SGD SHP SLE SOS SRD SSP STN SVC SYP SZL THB TJS TMT TND TOP TRY
  TTD TWD TZS UAH UGX USD UYU UZS VES VND VUV WST XAF XCD XCG XOF XPF YER ZAR
  ZMW ZWG`.split(/\s+/);

/**
 * How many digits follow the decimal point: 2 for EUR, 0 for JPY, 3 for KWD.
 * Not read from Intl, whose data hides the subunits of some currencies.
 */
export function minorUnitDigits(currency: string): number {
  if (WITHOUT_SUBUNIT.has(currency)) {
    return 0;
  }

  return WITH_THREE_DIGITS.has(currency) ? 3 : 2;
}

const WITHOUT_SUBUNIT = new Set(
  'BIF CLP DJF GNF ISK JPY KMF KRW PYG RWF UGX VND VUV XAF XOF XPF'.split(' '),
);
const WITH_THREE_DIGITS = new Set('BHD IQD JOD KWD LYD OMR TND'.split(' '));

/** From an amount in minor units, for a document or an email. */
export function formatMoney(amount: number, currency: string): string {
  const digits = minorUnitDigits(currency);

  return `${(amount / 10 ** digits).toFixed(digits)} ${currency}`;
}
