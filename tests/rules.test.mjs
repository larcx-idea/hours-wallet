import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalCond, effectiveRules, screen, validateFederal, validateState } from '../js/rules-engine.js';
import { federal, state, rulesIndex } from './helpers/fixtures.mjs';

test('every rules file is valid: sources, citations, as-of dates, English and Spanish', () => {
  const fed = federal();
  assert.deepEqual(validateFederal(fed), []);
  const index = rulesIndex();
  assert.ok(index.states.length >= 7);
  for (const s of index.states) {
    const st = state(s.id);
    assert.equal(st.id, s.id);
    assert.deepEqual(validateState(st, fed), [], `${s.id} is valid`);
  }
});

test('seeded states include the early or announced ones', () => {
  const ids = rulesIndex().states.map((s) => s.id).sort();
  for (const id of ['AR', 'GA', 'IA', 'ID', 'IN', 'MT', 'NE']) assert.ok(ids.includes(id), id);
});

test('federal thresholds match the statute: 80 hours or 80 x $7.25', () => {
  const t = federal().thresholds;
  assert.equal(t.hours_per_month, 80);
  assert.equal(t.income_per_month, 80 * t.minimum_wage);
  assert.equal(t.income_per_month, 580);
});

test('validator rejects a state rule without a source or with an illegal look-back', () => {
  const fed = federal();
  const bad = {
    ...state('NE'),
    overrides: {
      application_lookback: { value: { months: 6 }, source: 'nope', as_of: '2026-11-27', verified: true },
      cure_days: { value: 10, source: 'ne-dhhs-wr', as_of: '2026-11-27', verified: true },
    },
  };
  const problems = validateState(bad, fed);
  assert.ok(problems.some((p) => p.includes('months must be 1-3')));
  assert.ok(problems.some((p) => p.includes('source "nope"')));
  assert.ok(problems.some((p) => p.includes('shorter than 30 days')));
});

test('three-valued conditions: unsure and unanswered are unknown', () => {
  const c = { any: [{ q: 'a', is: 'yes' }, { q: 'b', is: 'yes' }] };
  assert.equal(evalCond(c, { a: 'yes' }), true);
  assert.equal(evalCond(c, { a: 'no', b: 'no' }), false);
  assert.equal(evalCond(c, { a: 'no', b: 'unsure' }), null);
  assert.equal(evalCond({ all: [{ q: 'a', is: 'yes' }, { q: 'b', is: 'yes' }] }, { a: 'no' }), false);
  assert.equal(evalCond({ not: { q: 'a', is: 'yes' } }, { a: 'no' }), true);
  assert.equal(evalCond({ q: 'age', lt: 19 }, { age: '18' }), true);
  assert.equal(evalCond({ q: 'age', gte: 65 }, { age: '' }), null);
  assert.throws(() => evalCond({ q: 'a' }, { a: 'yes' }));
});

test('parent of a 10-year-old: likely exempt, caregiver letter suggested', () => {
  const r = screen({ age: '31', child13: 'yes' }, effectiveRules(federal()));
  assert.equal(r.status, 'likely_exempt');
  assert.deepEqual(r.exempt.map((x) => x.id), ['caregiver_child']);
  assert.ok(r.letters.includes('caregiver_attestation'));
});

test('age 66 or Medicare: rule does not apply', () => {
  assert.equal(screen({ age: '66' }, effectiveRules(federal())).status, 'not_subject');
  assert.equal(screen({ age: '40', medicare: 'yes' }, effectiveRules(federal())).status, 'not_subject');
});

test('unsure about frailty: worth checking, clinician statement suggested', () => {
  const r = screen({ age: '45', complex: 'unsure' }, effectiveRules(federal()));
  assert.equal(r.status, 'check');
  assert.deepEqual(r.maybe.map((x) => x.id), ['frail_complex']);
  assert.ok(r.letters.includes('clinician_frailty'));
});

test('student: meets the rule through school', () => {
  const r = screen({ age: '22', student: 'yes' }, effectiveRules(federal()));
  assert.equal(r.status, 'path');
  assert.ok(r.letters.includes('school_enrollment'));
});

test('everything answered no: rule likely applies', () => {
  const fed = federal();
  const answers = Object.fromEntries(fed.questions.map((q) => [q.id, q.type === 'number' ? '35' : 'no']));
  answers.expansion = 'yes';
  assert.equal(screen(answers, effectiveRules(fed)).status, 'likely_subject');
});

test('hardship options depend on the state choice', () => {
  const fed = federal();
  const answers = { age: '40', inpatient: 'yes' };
  const base = screen(answers, effectiveRules(fed));
  assert.deepEqual(base.hardship, []);
  assert.deepEqual(base.maybe.map((x) => x.id), ['inpatient'], 'unknown state choice: worth checking');
  const idaho = screen(answers, effectiveRules(fed, state('ID')));
  assert.deepEqual(idaho.hardship.map((x) => x.id), ['inpatient'], 'Idaho offers it');
  const custom = { ...state('ID'), hardship_options: { inpatient: { ...state('ID').hardship_options.inpatient, value: 'not_adopted' } } };
  const no = screen(answers, effectiveRules(fed, custom));
  assert.deepEqual([...no.hardship, ...no.maybe], []);
});

test('state overrides change the timeline and keep provenance', () => {
  const eff = effectiveRules(federal(), state('NE'));
  assert.equal(eff.timeline.start_date, '2026-05-01');
  assert.equal(eff.timeline.application_lookback.months, 1);
  assert.equal(eff.timeline.application_lookback.months_max, 3, 'federal fields kept');
  assert.equal(eff.provenance.renewal_review.state, 'NE');
  assert.match(eff.sources[eff.provenance.renewal_review.source].url, /^https:\/\/dhhs\.ne\.gov\//);
  const ga = effectiveRules(federal(), state('GA'));
  assert.equal(ga.timeline.renewal_every_months, 12);
  const fed = effectiveRules(federal());
  assert.equal(fed.timeline.start_date, '2027-01-01');
  assert.equal(fed.state, null);
});

test('unverified states fall back to federal rules and say so', () => {
  for (const id of ['MT', 'AR']) {
    const st = state(id);
    assert.equal(st.status, 'unverified');
    assert.deepEqual(st.overrides, {});
    assert.match(st.summary.en, /pull request/);
  }
});

// Regression: age -5 or 200 used to say "The rule may not apply to you".
test('out-of-range or malformed ages are treated as unanswered, not as under 19 or over 64', () => {
  const eff = effectiveRules(federal());
  for (const age of ['-5', '200', '121', 'abc', '1e3', -5, 200]) {
    const r = screen({ age }, eff);
    assert.equal(r.status, 'incomplete', `age ${age}`);
    assert.equal(r.answered, 0, `age ${age} is not counted as answered`);
  }
  assert.equal(screen({ age: '18' }, eff).status, 'not_subject');
  assert.equal(screen({ age: '65' }, eff).status, 'not_subject');
  assert.equal(screen({ age: '19' }, eff).status, 'incomplete');
  assert.equal(screen({ age: '120' }, eff).status, 'not_subject');
  // A bad age does not hide a real exemption.
  assert.equal(screen({ age: '-5', child13: 'yes' }, eff).status, 'likely_exempt');
  // Unknown yes/no values are ignored too.
  assert.equal(screen({ age: '30', child13: 'maybe' }, eff).status, 'incomplete');
});

test('Indiana renewal window is marked as an assumption, and the state as partial', () => {
  const st = state('IN');
  assert.equal(st.overrides.renewal_review.verified, false);
  assert.equal(st.status, 'partial');
  const eff = effectiveRules(federal(), st);
  assert.equal(eff.provenance.renewal_review.verified, false);
  assert.equal(eff.timeline.check_every_months, 3);
});
