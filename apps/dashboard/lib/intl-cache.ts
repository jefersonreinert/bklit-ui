/**
 * Number and date formatters made once and reused. `toLocaleString(locale,
 * options)` builds a new Intl formatter on every call — on a live chart
 * that is hundreds per second and was most of the time spent per tick.
 */

const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

export function numberFormat(
  locale: string | undefined,
  options: Intl.NumberFormatOptions = {}
): Intl.NumberFormat {
  const key = `${locale ?? ""}|${JSON.stringify(options)}`;
  let f = numbers.get(key);
  if (!f) {
    f = new Intl.NumberFormat(locale, options);
    numbers.set(key, f);
  }
  return f;
}

export function dateFormat(
  locale: string | undefined,
  options: Intl.DateTimeFormatOptions = {}
): Intl.DateTimeFormat {
  const key = `${locale ?? ""}|${JSON.stringify(options)}`;
  let f = dates.get(key);
  if (!f) {
    f = new Intl.DateTimeFormat(locale, options);
    dates.set(key, f);
  }
  return f;
}

let localZone: string | null = null;
/** The device time zone (asked once). */
export function deviceTimeZone(): string {
  localZone ??= Intl.DateTimeFormat().resolvedOptions().timeZone;
  return localZone;
}
