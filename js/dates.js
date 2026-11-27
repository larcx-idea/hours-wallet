// Date helpers. All math is done on calendar dates ("YYYY-MM-DD") and
// months ("YYYY-MM") in UTC so time zones and daylight saving never shift a day.

const DAY = 86400000;
const pad = (n) => String(n).padStart(2, '0');

export function toUTC(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

export function fromUTC(ms) {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function isISODate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  return fromUTC(toUTC(s)) === s;
}

export function isMonthKey(s) {
  return typeof s === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
}

/** Today's date in the device's local time zone. */
export function todayISO(now = new Date()) {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export function addDays(iso, n) {
  return fromUTC(toUTC(iso) + n * DAY);
}

/** Whole days from a to b (positive when b is later). */
export function daysBetween(a, b) {
  return Math.round((toUTC(b) - toUTC(a)) / DAY);
}

export function monthOf(iso) {
  return iso.slice(0, 7);
}

export function addMonths(key, n) {
  const [y, m] = key.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

/** Add months to a date, clamping to the end of a shorter month (Jan 31 + 1 = Feb 28). */
export function addMonthsToDate(iso, n) {
  const key = addMonths(monthOf(iso), n);
  const day = Math.min(Number(iso.slice(8, 10)), Number(endOfMonth(key).slice(8, 10)));
  return `${key}-${pad(day)}`;
}

export function endOfMonth(key) {
  const [y, m] = key.split('-').map(Number);
  return fromUTC(Date.UTC(y, m, 0));
}

/** Inclusive list of month keys from a to b. Empty if b < a. */
export function monthRange(a, b) {
  const out = [];
  for (let k = a; k <= b; k = addMonths(k, 1)) out.push(k);
  return out;
}

const locale = (lang) => (lang === 'es' ? 'es-US' : 'en-US');
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);

export function monthLabel(key, lang = 'en', style = 'long') {
  const [y, m] = key.split('-').map(Number);
  const f = new Intl.DateTimeFormat(locale(lang), { month: style, year: 'numeric', timeZone: 'UTC' });
  return cap(f.format(new Date(Date.UTC(y, m - 1, 1))));
}

export function dateLabel(iso, lang = 'en', style = 'medium') {
  const f = new Intl.DateTimeFormat(locale(lang), { dateStyle: style, timeZone: 'UTC' });
  return f.format(new Date(toUTC(iso)));
}
