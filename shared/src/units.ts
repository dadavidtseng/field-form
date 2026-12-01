/**
 * ---------------------------------------------------------------------------------------------------
 * units.ts
 *
 * Length units: conversion, display and parsing.
 *
 * Lengths are stored as integer micrometres (1 in = 25 400 µm exactly), so unit conversion
 * and rounding only ever happen at the display edge, never in stored data.
 *
 * @module shared/units
 * ---------------------------------------------------------------------------------------------------
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * A length in micrometres.
 */
export type Um = number;

/**
 * ---------------------------------------------------------------------------------------------------
 * An area in square micrometres.
 */
export type SqUm = number;

/**
 * ---------------------------------------------------------------------------------------------------
 * How lengths are shown: feet-inches or millimetres.
 * Stored data is the same either way.
 */
export type UnitSystem = 'imperial' | 'metric';

export const UM_PER_INCH = 25_400;
export const UM_PER_FOOT = 12 * UM_PER_INCH;
const UM_PER_MM = 1_000;
export const SQ_UM_PER_SQ_FT = UM_PER_FOOT * UM_PER_FOOT;
const SQ_UM_PER_SQ_M = 1e12;

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts inches to whole micrometres.
 */
export const inches = (n: number): Um => Math.round(n * UM_PER_INCH);

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts feet to whole micrometres.
 */
export const feet = (n: number): Um => Math.round(n * UM_PER_FOOT);

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts millimetres to whole micrometres.
 */
export const mm = (n: number): Um => Math.round(n * UM_PER_MM);

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats a length: tape lengths to 1/16" or 1 mm, caliper ("detail") values to 1/32" or 0.01 mm.
 */
export function formatLength(um: Um, system: UnitSystem = 'imperial', detail = false): string {
  return system === 'imperial' ? formatFeetInches(um, detail ? 32 : 16) : formatMillimetres(um, detail ? 2 : 0);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats a length as `12' 4-3/8"`, rounded to the nearest 1/`denominator` inch with carry
 * (11-63/64" at 1/16 becomes 1' 0"). Under a foot the feet part is omitted.
 */
export function formatFeetInches(um: Um, denominator = 16): string {
  const sign = um < 0 ? '-' : '';
  const ticks = Math.round((Math.abs(um) * denominator) / UM_PER_INCH);
  const ticksPerFoot = 12 * denominator;
  const feetPart = Math.floor(ticks / ticksPerFoot);
  const remainder = ticks % ticksPerFoot;
  const whole = Math.floor(remainder / denominator);
  let numerator = remainder % denominator;
  let reducedDenominator = denominator;

  if (numerator) {
    const divisor = gcd(numerator, reducedDenominator);
    numerator /= divisor;
    reducedDenominator /= divisor;
  }
  const fraction = `${numerator}/${reducedDenominator}`;
  const inchPart = numerator ? (whole ? `${whole}-${fraction}` : fraction) : `${whole}`;
  return feetPart ? `${sign}${feetPart}' ${inchPart}"` : `${sign}${inchPart}"`;
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function formatMillimetres(um: Um, decimals: number): string {
  return `${(um / UM_PER_MM).toFixed(decimals)} mm`;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the other unit system, for showing a value's secondary reading (e.g. mm under ft-in).
 */
export const otherSystem = (system: UnitSystem): UnitSystem => (system === 'imperial' ? 'metric' : 'imperial');

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats an area as square feet (one decimal) or square metres (two decimals).
 */
export function formatArea(sqUm: SqUm, system: UnitSystem = 'imperial'): string {
  return system === 'imperial'
    ? `${(sqUm / SQ_UM_PER_SQ_FT).toFixed(1)} sq ft`
    : `${(sqUm / SQ_UM_PER_SQ_M).toFixed(2)} m²`;
}

const METRIC = /^(?<amount>\d+(?:\.\d+)?)\s*(?<unit>mm|cm|m)$/;
const FEET = /^(?:(?<feet>\d+(?:\.\d+)?)\s*(?:'|ft)\s*)?(?<rest>.*)$/;
// Either `W`, `W-N/D` / `W N/D` (separator required), or a bare `N/D`.
const INCHES = /^(?:(?<whole>\d+(?:\.\d+)?)(?:[\s-]+(?<num>\d+)\/(?<den>\d+))?|(?<bareNum>\d+)\/(?<bareDen>\d+))?$/;
const INCH_MARK = /("|in)$/;
const MM_PER_METRIC_UNIT = { mm: 1, cm: 10, m: 1000 } as const;

/**
 * ---------------------------------------------------------------------------------------------------
 * Parses what a person types or reads off a plan: `12' 4-3/8"`, `12'4 3/8`, `4-3/8"`,
 * `3/8"`, `12.5'`, `150.5"`, `3760 mm`, `376 cm`, `3.76 m`.
 *
 * @param defaultUnit - Unit for a bare number with no mark, e.g. `150`.
 * @returns The length, or null for anything it cannot read unambiguously.
 */
export function parseLength(input: string, defaultUnit: 'in' | 'mm' = 'in'): Um | null {
  const s = normalizeMarks(input);

  if (!s) return null;
  const metric = METRIC.exec(s)?.groups;

  if (metric) return mm(Number(metric.amount) * MM_PER_METRIC_UNIT[metric.unit as keyof typeof MM_PER_METRIC_UNIT]);
  const feetGroups = FEET.exec(s)?.groups;

  if (!feetGroups) return null;
  const feetText = feetGroups.feet;
  const hadInchMark = INCH_MARK.test(feetGroups.rest ?? '');
  const rest = (feetGroups.rest ?? '').replace(INCH_MARK, '').trim();

  if (!feetText && !rest) return null;
  const inch = INCHES.exec(rest)?.groups;

  if (!inch) return null;
  const numerator = inch.num ?? inch.bareNum;
  const denominator = inch.den ?? inch.bareDen;

  if (!feetText && !inch.whole && !numerator) return null;
  if (numerator && Number(denominator) === 0) return null;
  const inchTotal = (inch.whole ? Number(inch.whole) : 0) + (numerator ? Number(numerator) / Number(denominator) : 0);
  const bareNumber = !feetText && !hadInchMark && !numerator;

  if (bareNumber && defaultUnit === 'mm') return mm(inchTotal);
  return inches((feetText ? Number(feetText) : 0) * 12 + inchTotal);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Lower-cases, folds typographic primes and quotes to ' and ", and collapses whitespace.
 */
function normalizeMarks(input: string): string {
  return input.trim().toLowerCase().replace(/[″”“]/g, '"').replace(/[′’‘]/g, "'").replace(/\s+/g, ' ');
}
