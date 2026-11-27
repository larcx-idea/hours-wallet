import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as D from '../js/dates.js';

test('month arithmetic crosses year boundaries', () => {
  assert.equal(D.addMonths('2026-11', 2), '2027-01');
  assert.equal(D.addMonths('2027-01', -1), '2026-12');
  assert.equal(D.addMonths('2026-03', -15), '2024-12');
  assert.deepEqual(D.monthRange('2026-11', '2027-02'), ['2026-11', '2026-12', '2027-01', '2027-02']);
  assert.deepEqual(D.monthRange('2027-02', '2026-11'), []);
});

test('day arithmetic ignores daylight saving time', () => {
  assert.equal(D.addDays('2026-03-07', 1), '2026-03-08');
  assert.equal(D.addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(D.addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(D.daysBetween('2026-11-01', '2026-11-02'), 1);
  assert.equal(D.daysBetween('2026-03-01', '2026-04-01'), 31);
  assert.equal(D.addDays('2024-02-28', 1), '2024-02-29');
});

test('adding months to a date clamps to the end of short months', () => {
  assert.equal(D.addMonthsToDate('2026-08-31', 6), '2027-02-28');
  assert.equal(D.addMonthsToDate('2026-07-15', 6), '2027-01-15');
  assert.equal(D.endOfMonth('2028-02'), '2028-02-29');
});

test('date validation', () => {
  assert.ok(D.isISODate('2027-01-01'));
  assert.ok(!D.isISODate('2027-02-30'));
  assert.ok(!D.isISODate('01/02/2027'));
  assert.ok(D.isMonthKey('2027-12'));
  assert.ok(!D.isMonthKey('2027-13'));
});

test('labels in English and Spanish', () => {
  assert.equal(D.monthLabel('2027-01', 'en'), 'January 2027');
  assert.equal(D.monthLabel('2027-01', 'es'), 'Enero de 2027');
  assert.match(D.dateLabel('2026-12-17', 'en', 'long'), /December 17, 2026/);
});
