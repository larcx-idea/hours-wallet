// Sample data for the 60-second demo: a cashier who also does food delivery
// and volunteers at a food pantry. Every name and number here is made up.
// Dates are relative to "today" so the demo always looks current.

import { addMonths, monthOf, addDays } from './dates.js';
import { cleanEntry } from './ledger.js';

export function makeDemoData(today) {
  const m0 = monthOf(today);
  const d = (offset, day) => `${addMonths(m0, offset)}-${String(day).padStart(2, '0')}`;
  const cap = (iso) => (iso > today ? today : iso);
  const raw = [
    // 3 months ago: half-time at community college, plus a few shifts
    { type: 'school', date: d(-3, 2), source: 'City Community College', halfTime: true, hours: 0, notes: 'Fall term, 7 credits', demoPhoto: null },
    { type: 'job', date: d(-3, 15), source: 'Corner Market', hours: 10, pay: 125, notes: 'Pay period 1 of 2' },
    // 2 months ago: steady shifts, passes on income
    { type: 'job', date: d(-2, 7), source: 'Corner Market', hours: 16, pay: 200, demoPhoto: 'stub' },
    { type: 'job', date: d(-2, 14), source: 'Corner Market', hours: 16, pay: 200 },
    { type: 'job', date: d(-2, 28), source: 'Corner Market', hours: 16, pay: 200, demoPhoto: 'stub' },
    { type: 'volunteer', date: d(-2, 20), source: 'Eastside Food Pantry', hours: 6, supervisor: 'Maria Lopez', contact: '(555) 010-0142' },
    // last month: fewer shifts, gig deliveries fill the gap
    { type: 'job', date: d(-1, 10), source: 'Corner Market', hours: 14, pay: 175, demoPhoto: 'stub' },
    { type: 'job', date: d(-1, 24), source: 'Corner Market', hours: 12, pay: 150 },
    { type: 'gig', date: d(-1, 27), source: 'Food delivery app', pay: 410, expenses: 95, hours: 31, notes: 'Weekly payouts, mileage as expenses', demoPhoto: 'gig' },
    { type: 'volunteer', date: d(-1, 18), source: 'Eastside Food Pantry', hours: 8, supervisor: 'Maria Lopez', contact: '(555) 010-0142', demoPhoto: 'signin' },
    // this month so far: not there yet
    { type: 'job', date: cap(d(0, 6)), source: 'Corner Market', hours: 15, pay: 187.5, demoPhoto: 'stub' },
    { type: 'gig', date: cap(d(0, 9)), source: 'Food delivery app', pay: 160, expenses: 40, hours: 12 },
    { type: 'volunteer', date: cap(d(0, 3)), source: 'Eastside Food Pantry', hours: 10, supervisor: 'Maria Lopez', contact: '(555) 010-0142' },
  ];
  const entries = raw.map((r, i) => ({ ...cleanEntry({ ...r, id: `demo_${i + 1}`, demo: true }), demoPhoto: r.demoPhoto || null }));
  const settings = {
    state: 'IN',
    mode: 'renewal',
    renewalDate: addDays(today, 34),
    noticeDate: addDays(today, -9),
    name: 'Sam Rivera (sample)',
    answers: { age: '34', expansion: 'yes', child13: 'no', care_disabled: 'no', pregnant: 'no', complex: 'unsure' },
    monthNotes: {},
    // The demo shows off the bilingual packet: Create PDF gives English and Spanish.
    packet: { lang: 'both' },
  };
  return { entries, settings };
}
