import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../js/ledger.js';
import { effectiveRules, rateMonthNote } from '../js/rules-engine.js';
import { makeDemoData } from '../js/demo.js';
import { federal, state } from './helpers/fixtures.mjs';

const TH = { hours_per_month: 80, income_per_month: 580 };
const e = (o) => L.cleanEntry({ date: '2027-01-10', source: 'Somewhere', ...o });

test('hours from different activities add up toward 80', () => {
  const entries = [
    e({ type: 'job', hours: 30, pay: 300 }),
    e({ type: 'volunteer', hours: 20, supervisor: 'A. Lee' }),
    e({ type: 'work_program', hours: 15 }),
    e({ type: 'school', hours: 15 }),
  ];
  const s = L.summarizeMonth(entries, '2027-01', TH);
  assert.equal(s.hours.total, 80);
  assert.deepEqual(s.metBy, ['hours']);
  assert.equal(s.hoursShort, 0);
});

test('income test: a gig worker can pass on income alone, counted after expenses', () => {
  const entries = [e({ type: 'gig', pay: 700, expenses: 100, hours: 25 })];
  const s = L.summarizeMonth(entries, '2027-01', TH);
  assert.equal(s.income.gigNet, 600);
  assert.equal(s.income.total, 600);
  assert.deepEqual(s.metBy, ['income']);
  assert.equal(s.hours.total, 25);
});

test('gig expenses can push a month below the income line (conservative count)', () => {
  const s = L.summarizeMonth([e({ type: 'gig', pay: 600, expenses: 40 })], '2027-01', TH);
  assert.equal(s.income.total, 560);
  assert.equal(s.met, false);
  assert.equal(s.incomeShort, 20);
});

test('hours and income are separate tests, never added together', () => {
  const entries = [e({ type: 'volunteer', hours: 40 }), e({ type: 'gig', pay: 290 })];
  const s = L.summarizeMonth(entries, '2027-01', TH);
  assert.equal(s.met, false);
  assert.equal(s.hoursPct, 0.5);
  assert.equal(s.incomePct, 0.5);
});

test('half-time school meets the month on its own', () => {
  const s = L.summarizeMonth([e({ type: 'school', halfTime: true })], '2027-01', TH);
  assert.deepEqual(s.metBy, ['school']);
});

test('a month marked exempt counts, with its reason, when the reason is confirmed', () => {
  const s = L.summarizeMonth([], '2027-01', TH, { reason: 'inpatient', text: 'Jan 3-9', status: 'counts' });
  assert.equal(s.met, true);
  assert.deepEqual(s.metBy, ['exempt']);
  assert.equal(s.exempt.reason, 'inpatient');
  assert.equal(s.exemptUnconfirmed, null);
});

test('a marked month with an unconfirmed reason (or no status at all) is shown but not counted', () => {
  for (const note of [{ reason: 'other', status: 'check' }, { reason: 'inpatient', status: 'not_offered' }, { reason: 'inpatient' }]) {
    const s = L.summarizeMonth([], '2027-01', TH, note);
    assert.equal(s.met, false, JSON.stringify(note));
    assert.deepEqual(s.metBy, []);
    assert.equal(s.exempt.reason, note.reason);
    assert.ok(s.exemptUnconfirmed);
  }
  // Real hours still count on their own in a marked month.
  const worked = L.summarizeMonth([e({ type: 'job', hours: 80 })], '2027-01', TH, { reason: 'other', status: 'check' });
  assert.deepEqual(worked.metBy, ['hours']);
});

// Regression (review): in the Indiana demo, marking the unmet Jun, Jul and Nov 2026 as
// "high-unemployment county" made the window read "needs 3 of these 6 months, you have 6",
// although Indiana has not said it offers that hardship option.
test('Indiana: months marked as an unconfirmed hardship option do not count toward the window', () => {
  const { entries, settings } = makeDemoData('2026-11-27');
  const eff = effectiveRules(federal(), state('IN'));
  const notes = { '2026-06': { reason: 'unemployment_county' }, '2026-07': { reason: 'unemployment_county' }, '2026-11': { reason: 'unemployment_county' } };
  const win = L.reviewWindow({ mode: 'renewal', renewalDate: settings.renewalDate }, eff.timeline);
  assert.deepEqual(win.months, ['2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11']);
  const sums = win.months.map((m) => L.summarizeMonth(entries, m, eff.thresholds, rateMonthNote(notes[m], eff)));
  const ws = L.windowStatus(win, sums);
  assert.equal(ws.met, 3, 'only the 3 months met by school or income');
  assert.equal(ws.unconfirmed, 3);
  for (const m of ['2026-06', '2026-07', '2026-11']) {
    const s = sums.find((x) => x.month === m);
    assert.equal(s.met, false, m);
    assert.equal(s.exemptUnconfirmed, 'check', m);
  }
  // With only the school month logged, the marks must not flip the window to "covered".
  const school = entries.filter((x) => x.type === 'school');
  const ws2 = L.windowStatus(win, win.months.map((m) => L.summarizeMonth(school, m, eff.thresholds, rateMonthNote(notes[m], eff))));
  assert.equal(ws2.met, 1);
  assert.equal(ws2.ok, false);
});

test('a hardship option the state has adopted, or a federal exemption, does count', () => {
  const idaho = effectiveRules(federal(), state('ID'));
  const s = L.summarizeMonth([], '2027-01', TH, rateMonthNote({ reason: 'inpatient' }, idaho));
  assert.deepEqual(s.metBy, ['exempt'], 'Idaho has adopted the hospital-stay option');
  const fed = effectiveRules(federal());
  assert.deepEqual(L.summarizeMonth([], '2027-01', TH, rateMonthNote({ reason: 'pregnant_postpartum' }, fed)).metBy, ['exempt']);
  assert.equal(L.summarizeMonth([], '2027-01', TH, rateMonthNote({ reason: 'inpatient' }, fed)).met, false, 'federal baseline: a state option is unknown');
});

test('only entries in the month are counted', () => {
  const entries = [e({ type: 'job', hours: 90, date: '2026-12-31' }), e({ type: 'job', hours: 10, date: '2027-01-01' })];
  assert.equal(L.summarizeMonth(entries, '2027-01', TH).hours.total, 10);
});

test('seasonal workers: average income over the 6 months before', () => {
  const entries = [
    e({ type: 'job', pay: 2000, date: '2026-07-15' }),
    e({ type: 'job', pay: 1600, date: '2026-08-15' }),
  ];
  const s = L.seasonalAverage(entries, '2027-01', TH);
  assert.deepEqual(s.months, ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
  assert.equal(s.average, 600);
  assert.equal(s.met, true);
});

test('validation catches missing fields and flags missing proof', () => {
  const bad = L.cleanEntry({ type: 'job', date: '2027-02-30', source: '' });
  assert.deepEqual(L.validateEntry(bad).errors, ['date', 'source', 'amount']);
  const vol = L.cleanEntry({ type: 'volunteer', date: '2027-01-02', source: 'Pantry', hours: 4 });
  assert.deepEqual(L.validateEntry(vol), { errors: [], warnings: ['supervisor', 'no_proof'] });
  assert.equal(L.cleanEntry({ type: 'job', pay: '$1,234.50' }).pay, 1234.5);
  assert.equal(L.cleanEntry({ type: 'volunteer', pay: 50 }).pay, 0, 'volunteer hours carry no pay');
});

test('review window: Indiana renewal looks at 6 months and needs 3', () => {
  const eff = effectiveRules(federal(), state('IN'));
  const win = L.reviewWindow({ mode: 'renewal', renewalDate: '2027-03-15' }, eff.timeline);
  assert.deepEqual(win.months, ['2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02']);
  assert.equal(win.required, 3);
  assert.equal(win.assumed, false);
});

test('review window: Nebraska application looks at the month before', () => {
  const eff = effectiveRules(federal(), state('NE'));
  const win = L.reviewWindow({ mode: 'application', applicationDate: '2027-02-10' }, eff.timeline);
  assert.deepEqual(win.months, ['2027-01']);
  assert.equal(win.required, 1);
});

test('review window: federal baseline assumes the longest look-back and says so', () => {
  const eff = effectiveRules(federal());
  const app = L.reviewWindow({ mode: 'application', applicationDate: '2027-04-01' }, eff.timeline);
  assert.deepEqual(app.months, ['2027-01', '2027-02', '2027-03']);
  assert.equal(app.assumed, true);
  const ren = L.reviewWindow({ mode: 'renewal', renewalDate: '2027-07-01' }, eff.timeline);
  assert.equal(ren.months.length, 6);
  assert.equal(ren.required, null);
  assert.equal(L.reviewWindow({ mode: 'renewal', renewalDate: '' }, eff.timeline), null);
});

test('window status counts covered months; application months must all be met', () => {
  const win = { months: ['2027-01', '2027-02', '2027-03'], required: 3, consecutive: true, assumed: false };
  const sums = [{ month: '2027-01', met: true }, { month: '2027-02', met: false }, { month: '2027-03', met: true }];
  assert.deepEqual(L.windowStatus(win, sums).ok, false);
  const renewal = { months: ['2027-01', '2027-02', '2027-03'], required: 2, consecutive: false };
  assert.equal(L.windowStatus(renewal, sums).ok, true);
});

test('cure window: 30 calendar days, the day the notice arrives is day 1', () => {
  const c = L.cureWindow('2027-03-10', '2027-03-10');
  assert.equal(c.lastDay, '2027-04-08');
  assert.equal(c.daysLeft, 30);
  assert.equal(c.dayNumber, 1);
  assert.equal(c.disenrollNoLaterThan, '2027-05-31');
  assert.equal(L.cureWindow('2027-03-10', '2027-04-02').status, 'urgent');
  assert.equal(L.cureWindow('2027-03-10', '2027-04-08').daysLeft, 1);
  assert.equal(L.cureWindow('2027-03-10', '2027-04-09').status, 'closed');
  assert.equal(L.cureWindow('', '2027-04-09'), null);
});

test('renewal countdown', () => {
  assert.equal(L.renewalCountdown('2027-01-31', '2027-01-01'), 30);
  assert.equal(L.renewalCountdown('2026-12-31', '2027-01-01'), -1);
});

test('demo data tells the intended story', () => {
  const { entries, settings } = makeDemoData('2026-11-27');
  const eff = effectiveRules(federal(), state(settings.state));
  const months = L.monthsToShow(entries).sort();
  const sums = months.map((m) => L.summarizeMonth(entries, m, eff.thresholds));
  assert.deepEqual(sums.map((s) => s.metBy), [['school'], ['income'], ['income'], []]);
  const win = L.reviewWindow({ mode: 'renewal', renewalDate: settings.renewalDate }, eff.timeline);
  assert.equal(L.windowStatus(win, sums).ok, true);
  assert.equal(L.cureWindow(settings.noticeDate, '2026-11-27').daysLeft, 21);
  // Regression (review): the README promises a bilingual packet in the demo.
  assert.equal(settings.packet.lang, 'both');
  for (const en of entries) assert.deepEqual(L.validateEntry(en).errors, [], `${en.id} is valid`);
});

test('letter grouping sums by organization and month', () => {
  const entries = [
    e({ type: 'volunteer', source: 'Pantry', hours: 3, supervisor: 'M. L.' }),
    e({ type: 'volunteer', source: 'Pantry', hours: 4, date: '2027-01-20' }),
    e({ type: 'volunteer', source: 'Shelter', hours: 5 }),
  ];
  const rows = L.groupForLetters(entries, 'volunteer', ['2027-01']);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].hours, 7);
  assert.equal(rows[0].supervisor, 'M. L.');
});

// Regression: pay "1e308" used to be saved as Infinity and shown as "$Infinity", "Met by income".
test('validation rejects absurd amounts and dates instead of saving them', () => {
  const codes = (o) => L.validateEntry(L.cleanEntry({ date: '2026-11-10', source: 'Shop', ...o })).errors;
  assert.ok(codes({ type: 'job', hours: 10, pay: '1e308' }).includes('amount_too_big'));
  assert.ok(codes({ type: 'gig', pay: 100, expenses: '1e308' }).includes('amount_too_big'));
  assert.ok(codes({ type: 'job', pay: 1000001 }).includes('amount_too_big'));
  assert.deepEqual(codes({ type: 'job', hours: 10, pay: 1000000 }), []);
  assert.ok(codes({ type: 'job', hours: '1e308' }).includes('hours_too_many'));
  assert.ok(codes({ type: 'job', hours: 745 }).includes('hours_too_many'));
  assert.ok(codes({ type: 'job', hours: 8, date: '1900-01-01' }).includes('date_range'));
  assert.deepEqual(codes({ type: 'job', hours: 8, date: '2026-01-01' }), []);
});

// Regression (review): hours 10 with pay -500 was saved silently as $0, and hours -5 alone said "Add hours or pay".
test('a negative number is reported as a typo, not saved as zero', () => {
  const base = { type: 'job', date: '2026-11-10', source: 'Shop' };
  const r1 = L.checkForm({ ...base, hours: '10', pay: '-500' });
  assert.deepEqual(r1.errors, ['negative']);
  assert.deepEqual(r1.negative, ['pay']);
  const r2 = L.checkForm({ ...base, hours: '-5' });
  assert.deepEqual(r2.errors, ['negative'], 'not "Add hours or pay"');
  assert.deepEqual(L.checkForm({ type: 'gig', date: '2026-11-10', source: 'App', pay: '100', expenses: '-40' }).negative, ['expenses']);
  assert.deepEqual(L.checkForm({ ...base, hours: 10, pay: '-$1,000' }).negative, ['pay']);
  assert.deepEqual(L.checkForm({ ...base, hours: 10, pay: -Infinity }).negative, ['pay']);
  assert.deepEqual(L.checkForm({ ...base, hours: '10', pay: '125' }).errors, []);
  assert.deepEqual(L.checkForm({ ...base, hours: '10', pay: '' }).errors, []);
  assert.deepEqual(L.negativeFields({ hours: 'abc', pay: null }), []);
});

test('every demo entry passes validation (so a demo backup can be restored)', () => {
  for (const en of makeDemoData('2026-11-27').entries) assert.deepEqual(L.validateEntry(en).errors, [], en.id);
});

test('README example row 3: 15 h shift + delivery ($160 - $40, 12 h) + 10 h volunteering = 37 h, $307.50', () => {
  const entries = [
    e({ type: 'job', hours: 15, pay: 187.5 }),
    e({ type: 'gig', pay: 160, expenses: 40, hours: 12 }),
    e({ type: 'volunteer', hours: 10, supervisor: 'M. Lopez' }),
  ];
  const s = L.summarizeMonth(entries, '2027-01', TH);
  assert.equal(s.hours.total, 37);
  assert.equal(s.income.total, 307.5);
  assert.equal(s.met, false);
  assert.equal(s.hoursShort, 43);
  assert.equal(s.incomeShort, 272.5);
});
