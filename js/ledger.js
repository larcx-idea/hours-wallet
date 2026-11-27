// The monthly ledger: pure functions, no DOM, no storage.
//
// Counting rules (from SSA 1902(xx)(2)):
//  - Hours path: work + community service + work program + school/training
//    hours are added together. 80 or more meets the month.
//  - Income path: monthly income of at least the federal minimum wage x 80 ($580).
//    Paid-job pay counts as entered. Gig income counts AFTER the expenses you
//    enter, to be conservative; your state may count gross. Hours and income are
//    separate tests: the law does not let you add half of one to half of the other.
//  - School: being enrolled at least half-time meets the month on its own.
//  - Seasonal workers: average monthly income over the preceding 6 months.
//  - A month you mark as exempt counts as covered, with its reason, when the
//    reason is a federal exemption or a hardship option your state has adopted.
//    A hardship option your state may not offer, or "Other reason", is shown as
//    "marked, not confirmed" and does NOT count, so the app never over-reassures.

import { monthOf, addMonths, monthRange, daysBetween, addDays, endOfMonth, isISODate } from './dates.js';

export const ENTRY_TYPES = ['job', 'gig', 'volunteer', 'school', 'work_program'];
/** Most hours one entry can hold: every hour of a 31-day month. */
export const MAX_HOURS = 24 * 31;
/** Largest pay or expense amount one entry can hold. Catches typos like 1e308 or an extra zero run. */
export const MAX_AMOUNT = 1000000;
/** Entry dates outside these years are almost certainly typos (for example 1900 or 20266). */
export const MIN_DATE = '2000-01-01';
export const MAX_DATE = '2099-12-31';

const round2 = (n) => Math.round(n * 100) / 100;

export function toAmount(v) {
  if (typeof v === 'number') return Number.isFinite(v) && v > 0 ? v : 0;
  const n = parseFloat(String(v ?? '').replace(/[$,\s]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

let counter = 0;
export function newId(prefix = 'e') {
  const rand = Math.random().toString(36).slice(2, 8);
  counter = (counter + 1) % 1e6;
  return `${prefix}_${Date.now().toString(36)}${counter.toString(36)}${rand}`;
}

/** Normalize raw form data into a stored entry. */
export function cleanEntry(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('Entry must be an object');
  const type = ENTRY_TYPES.includes(raw.type) ? raw.type : 'job';
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id.slice(0, 80) : newId('e'),
    type,
    date: String(raw.date || ''),
    source: String(raw.source || '').trim().slice(0, 120),
    hours: round2(toAmount(raw.hours)),
    pay: type === 'job' || type === 'gig' ? round2(toAmount(raw.pay)) : 0,
    expenses: type === 'gig' ? round2(toAmount(raw.expenses)) : 0,
    halfTime: type === 'school' ? Boolean(raw.halfTime) : false,
    supervisor: String(raw.supervisor || '').trim().slice(0, 120),
    contact: String(raw.contact || '').trim().slice(0, 120),
    notes: String(raw.notes || '').trim().slice(0, 500),
    attachmentIds: Array.isArray(raw.attachmentIds) ? raw.attachmentIds.filter((id) => typeof id === 'string' && id) : [],
    demo: Boolean(raw.demo),
    createdAt: typeof raw.createdAt === 'string' && raw.createdAt ? raw.createdAt : new Date().toISOString(),
  };
}

/** Raw form fields holding a negative number. cleanEntry turns those into 0, which would hide a typo. */
export function negativeFields(raw) {
  if (!raw || typeof raw !== 'object') return [];
  return ['hours', 'pay', 'expenses'].filter((k) => {
    const v = raw[k];
    if (v === undefined || v === null || v === '') return false;
    const n = typeof v === 'number' ? v : parseFloat(String(v).replace(/[$,\s]/g, ''));
    return n < 0; // NaN is false; -Infinity is caught
  });
}

/**
 * Clean and check raw form values in one step: { entry, errors, warnings, negative }.
 * A negative number is reported as the typo it is, never saved as $0 or 0 hours.
 */
export function checkForm(raw) {
  const entry = cleanEntry(raw);
  const { errors, warnings } = validateEntry(entry);
  const negative = negativeFields(raw);
  if (!negative.length) return { entry, errors, warnings, negative };
  return { entry, errors: ['negative', ...errors.filter((c) => c !== 'amount')], warnings, negative };
}

/** Returns { errors: [...codes], warnings: [...codes] } for a cleaned entry. */
export function validateEntry(e) {
  const errors = [];
  const warnings = [];
  if (!isISODate(e.date)) errors.push('date');
  else if (e.date < MIN_DATE || e.date > MAX_DATE) errors.push('date_range');
  if (!e.source) errors.push('source');
  const hasAmount = e.hours > 0 || e.pay > 0 || (e.type === 'school' && e.halfTime);
  if (!hasAmount) errors.push('amount');
  // "!(x <= max)" also catches Infinity and NaN.
  if (!(e.hours <= MAX_HOURS)) errors.push('hours_too_many');
  if (!(e.pay <= MAX_AMOUNT) || !(e.expenses <= MAX_AMOUNT)) errors.push('amount_too_big');
  if (e.type === 'volunteer' && !e.supervisor) warnings.push('supervisor');
  if (e.type === 'gig' && e.expenses > e.pay && e.pay > 0) warnings.push('expenses_exceed');
  if (e.attachmentIds.length === 0) warnings.push('no_proof');
  return { errors, warnings };
}

export function summarizeMonth(entries, month, thresholds, note = null) {
  const list = entries.filter((e) => monthOf(e.date) === month);
  const hours = { job: 0, gig: 0, volunteer: 0, school: 0, work_program: 0 };
  let jobPay = 0;
  let gigGross = 0;
  let gigExpenses = 0;
  let halfTime = false;
  let withProof = 0;
  for (const e of list) {
    hours[e.type] += e.hours;
    if (e.type === 'job') jobPay += e.pay;
    if (e.type === 'gig') {
      gigGross += e.pay;
      gigExpenses += e.expenses;
    }
    if (e.type === 'school' && e.halfTime) halfTime = true;
    if (e.attachmentIds && e.attachmentIds.length) withProof += 1;
  }
  for (const k of Object.keys(hours)) hours[k] = round2(hours[k]);
  const totalHours = round2(Object.values(hours).reduce((a, b) => a + b, 0));
  const gigNet = round2(Math.max(0, gigGross - gigExpenses));
  const totalIncome = round2(jobPay + gigNet);
  const H = thresholds.hours_per_month;
  const I = thresholds.income_per_month;
  const metBy = [];
  if (totalHours >= H) metBy.push('hours');
  if (totalIncome >= I) metBy.push('income');
  if (halfTime) metBy.push('school');
  // A marked month counts only when its reason is known to count (note.status
  // 'counts', set by rateMonthNote in rules-engine.js). Anything else, including
  // a note with no status, is shown as "marked, not confirmed" and not counted.
  const reasonStatus = note && note.reason ? (note.status || 'check') : null;
  if (reasonStatus === 'counts') metBy.push('exempt');
  return {
    month,
    entryCount: list.length,
    hours: { ...hours, total: totalHours },
    income: { job: round2(jobPay), gigGross: round2(gigGross), gigExpenses: round2(gigExpenses), gigNet, total: totalIncome },
    halfTime,
    exempt: reasonStatus ? { ...note, status: reasonStatus } : null,
    exemptUnconfirmed: reasonStatus && reasonStatus !== 'counts' ? reasonStatus : null,
    met: metBy.length > 0,
    metBy,
    hoursPct: Math.min(1, totalHours / H),
    incomePct: Math.min(1, totalIncome / I),
    hoursShort: round2(Math.max(0, H - totalHours)),
    incomeShort: round2(Math.max(0, I - totalIncome)),
    withProof,
    missingProof: list.length - withProof,
  };
}

/** Average monthly income over the 6 months before `month` (seasonal worker test). */
export function seasonalAverage(entries, month, thresholds) {
  const months = monthRange(addMonths(month, -6), addMonths(month, -1));
  const total = months.reduce((sum, m) => sum + summarizeMonth(entries, m, thresholds).income.total, 0);
  const average = round2(total / 6);
  return { months, average, met: average >= thresholds.income_per_month };
}

/** Months that have entries, notes, or fall in the review window, newest first. */
export function monthsToShow(entries, notes = {}, extra = []) {
  const set = new Set(extra);
  for (const e of entries) if (isISODate(e.date)) set.add(monthOf(e.date));
  for (const k of Object.keys(notes)) if (notes[k] && notes[k].reason) set.add(k);
  return [...set].sort().reverse();
}

/**
 * Which months the state is likely to look at.
 * settings: { mode: 'renewal'|'application', renewalDate, applicationDate }
 */
export function reviewWindow(settings, timeline) {
  if (settings.mode === 'application') {
    if (!isISODate(settings.applicationDate)) return null;
    const lb = timeline.application_lookback || {};
    const n = lb.months ?? lb.months_max ?? 3;
    const anchor = monthOf(settings.applicationDate);
    return {
      mode: 'application',
      months: monthRange(addMonths(anchor, -n), addMonths(anchor, -1)),
      required: n,
      consecutive: true,
      assumed: lb.months == null,
      anchor: settings.applicationDate,
    };
  }
  if (!isISODate(settings.renewalDate)) return null;
  const rr = timeline.renewal_review || {};
  const w = rr.window_months ?? timeline.renewal_every_months ?? 6;
  const anchor = monthOf(settings.renewalDate);
  return {
    mode: 'renewal',
    months: monthRange(addMonths(anchor, -w), addMonths(anchor, -1)),
    required: rr.months_required ?? null,
    requiredMin: rr.months_required_min ?? 1,
    consecutive: false,
    assumed: rr.months_required == null,
    anchor: settings.renewalDate,
  };
}

/** How the logged months stack up against the review window. */
export function windowStatus(win, summaries) {
  if (!win) return null;
  const byMonth = new Map(summaries.map((s) => [s.month, s]));
  const metMonths = win.months.filter((m) => byMonth.get(m)?.met);
  // Months marked with a reason we cannot confirm: shown, never counted.
  const unconfirmed = win.months.filter((m) => !byMonth.get(m)?.met && byMonth.get(m)?.exemptUnconfirmed);
  const need = win.required ?? win.months.length;
  let ok = metMonths.length >= need;
  if (win.consecutive && ok) ok = win.months.every((m) => byMonth.get(m)?.met);
  return { met: metMonths.length, need, total: win.months.length, ok, metMonths, unconfirmed: unconfirmed.length, assumed: win.assumed };
}

export function renewalCountdown(renewalDate, today) {
  if (!isISODate(renewalDate)) return null;
  return daysBetween(today, renewalDate);
}

/**
 * 30-day cure window after a notice of noncompliance.
 * Day 1 is the day you received the notice (the conservative reading of
 * "30 calendar days, beginning on the date on which such notice ... is received").
 */
export function cureWindow(noticeDate, today, cureDays = 30) {
  if (!isISODate(noticeDate)) return null;
  const lastDay = addDays(noticeDate, cureDays - 1);
  const elapsed = daysBetween(noticeDate, today);
  let daysLeft;
  if (elapsed < 0) daysLeft = cureDays;
  else daysLeft = Math.max(0, cureDays - elapsed);
  const status = daysLeft === 0 ? 'closed' : daysLeft <= 7 ? 'urgent' : 'open';
  return {
    noticeDate,
    lastDay,
    daysLeft,
    status,
    dayNumber: elapsed < 0 ? 0 : Math.min(cureDays, elapsed + 1),
    disenrollNoLaterThan: endOfMonth(addMonths(monthOf(lastDay), 1)),
  };
}

/** Group entries for letter tables, e.g. volunteer hours by organization and month. */
export function groupForLetters(entries, type, months) {
  const out = new Map();
  for (const e of entries) {
    if (e.type !== type) continue;
    const m = monthOf(e.date);
    if (months && !months.includes(m)) continue;
    const key = `${e.source}|${m}`;
    const row = out.get(key) || { source: e.source, month: m, hours: 0, pay: 0, expenses: 0, supervisor: e.supervisor, contact: e.contact };
    row.hours = round2(row.hours + e.hours);
    row.pay = round2(row.pay + e.pay);
    row.expenses = round2(row.expenses + e.expenses);
    if (!row.supervisor && e.supervisor) row.supervisor = e.supervisor;
    if (!row.contact && e.contact) row.contact = e.contact;
    out.set(key, row);
  }
  return [...out.values()].sort((a, b) => (a.source + a.month).localeCompare(b.source + b.month));
}
