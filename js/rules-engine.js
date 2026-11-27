// Exemption screener driven by rules JSON (rules/federal.json + rules/states/*.json).
// Pure functions: no DOM, no fetch. See CONTRIBUTING.md for the file format.

export const RULE_KINDS = ['not_subject', 'exemption', 'hardship_option', 'compliance_path'];
export const OVERRIDE_KEYS = ['start_date', 'application_lookback', 'renewal_review', 'renewal_every_months', 'check_every_months', 'cure_days', 'hours_per_month', 'income_per_month'];
const THRESHOLD_KEYS = ['hours_per_month', 'income_per_month'];
export const HARDSHIP_CHOICES = ['adopted', 'not_adopted', 'unknown'];
export const QUESTION_SECTIONS = ['basics', 'family', 'health', 'status', 'ways', 'hardship'];
export const LETTER_IDS = ['clinician_frailty', 'caregiver_attestation', 'volunteer_supervisor', 'employer_hours', 'school_enrollment', 'gig_self_attestation'];

const clone = (o) => JSON.parse(JSON.stringify(o));
const UNKNOWN = null;

/**
 * Three-valued evaluation: true, false, or null (unknown / not answered / "unsure").
 * Condition forms: {q, is}, {q, in:[...]}, {q, lt}, {q, gte}, {any:[...]}, {all:[...]}, {not}.
 */
export function evalCond(c, answers = {}) {
  if (!c || typeof c !== 'object') throw new Error('Invalid condition');
  if (Array.isArray(c.any)) {
    let unknown = false;
    for (const s of c.any) {
      const r = evalCond(s, answers);
      if (r === true) return true;
      if (r === UNKNOWN) unknown = true;
    }
    return unknown ? UNKNOWN : false;
  }
  if (Array.isArray(c.all)) {
    let unknown = false;
    for (const s of c.all) {
      const r = evalCond(s, answers);
      if (r === false) return false;
      if (r === UNKNOWN) unknown = true;
    }
    return unknown ? UNKNOWN : true;
  }
  if (c.not) {
    const r = evalCond(c.not, answers);
    return r === UNKNOWN ? UNKNOWN : !r;
  }
  if (typeof c.q === 'string') {
    const ops = ['is', 'in', 'lt', 'gte'].filter((op) => op in c);
    if (ops.length !== 1 || ('in' in c && !Array.isArray(c.in))) throw new Error(`Invalid condition: ${JSON.stringify(c)}`);
    const v = answers[c.q];
    if (v === undefined || v === null || v === '' || v === 'unsure') return UNKNOWN;
    if ('is' in c) return v === c.is;
    if ('in' in c) return c.in.includes(v);
    const n = Number(v);
    if (!Number.isFinite(n)) return UNKNOWN;
    if ('lt' in c) return n < c.lt;
    if ('gte' in c) return n >= c.gte;
  }
  throw new Error(`Invalid condition: ${JSON.stringify(c)}`);
}

/** Question ids a condition refers to. */
export function refs(c, out = new Set()) {
  if (!c) return out;
  if (Array.isArray(c.any)) c.any.forEach((s) => refs(s, out));
  if (Array.isArray(c.all)) c.all.forEach((s) => refs(s, out));
  if (c.not) refs(c.not, out);
  if (typeof c.q === 'string') out.add(c.q);
  return out;
}

/** Merge a state file over the federal baseline. Keeps provenance for every changed value. */
export function effectiveRules(federal, state = null) {
  const eff = clone(federal);
  eff.provenance = eff.provenance || {};
  eff.sources = { ...federal.sources, ...(state ? state.sources : {}) };
  eff.state = null;
  for (const r of eff.rules) {
    r.stateChoice = r.kind === 'hardship_option' ? 'unknown' : undefined;
    r.stateNote = null;
  }
  if (!state) return eff;

  eff.state = {
    id: state.id,
    name: state.name,
    program: state.program,
    status: state.status,
    as_of: state.as_of,
    summary: state.summary,
    contact: state.contact || null,
    income_note: state.income_note || null,
  };
  for (const [key, ov] of Object.entries(state.overrides || {})) {
    if (!OVERRIDE_KEYS.includes(key)) continue;
    if (THRESHOLD_KEYS.includes(key)) eff.thresholds[key] = ov.value;
    else if (typeof ov.value === 'object' && ov.value !== null && typeof eff.timeline[key] === 'object' && eff.timeline[key] !== null) {
      eff.timeline[key] = { ...eff.timeline[key], ...ov.value };
    } else eff.timeline[key] = ov.value;
    eff.provenance[key] = { source: ov.source, as_of: ov.as_of, verified: ov.verified, note: ov.note, state: state.id };
  }
  const byId = new Map(eff.rules.map((r) => [r.id, r]));
  for (const [id, h] of Object.entries(state.hardship_options || {})) {
    const r = byId.get(id);
    if (r && r.kind === 'hardship_option') {
      r.stateChoice = h.value;
      r.stateNote = { note: h.note, source: h.source, as_of: h.as_of, verified: h.verified };
    }
  }
  for (const [id, n] of Object.entries(state.rule_notes || {})) {
    const r = byId.get(id);
    if (r) r.stateNote = { note: n.note, source: n.source, as_of: n.as_of, verified: n.verified };
  }
  for (const extra of state.extra_rules || []) {
    eff.rules.push({ ...clone(extra), stateChoice: extra.kind === 'hardship_option' ? 'adopted' : undefined, stateNote: null, fromState: state.id });
  }
  return eff;
}

/** Default range for number questions that do not set min/max (ages). */
export const NUMBER_MIN = 0;
export const NUMBER_MAX = 120;

/** Is this answer usable for this question? Out-of-range numbers (age -5 or 200) are not. */
export function validAnswer(q, v) {
  if (v === undefined || v === null || v === '') return false;
  if (q.type === 'number') {
    if (typeof v !== 'string' && typeof v !== 'number') return false;
    if (typeof v === 'string' && !/^\s*\d+(\.\d+)?\s*$/.test(v)) return false;
    const n = Number(v);
    return Number.isFinite(n) && n >= (q.min ?? NUMBER_MIN) && n <= (q.max ?? NUMBER_MAX);
  }
  return v === 'yes' || v === 'no' || v === 'unsure';
}

/**
 * Drop answers the screener cannot trust, so a typo is treated as "not answered"
 * (which leads to "check" or "incomplete") instead of a confident wrong result.
 */
export function cleanAnswers(answers, questions) {
  const out = {};
  const src = answers && typeof answers === 'object' ? answers : {};
  for (const q of questions || []) if (validAnswer(q, src[q.id])) out[q.id] = src[q.id];
  return out;
}

/**
 * Run the screener.
 * Returns { status, notSubject, exempt, hardship, paths, maybe, letters, answered, total }.
 * status: not_subject | likely_exempt | hardship | path | check | likely_subject | incomplete
 */
export function screen(rawAnswers, eff) {
  const answers = cleanAnswers(rawAnswers, eff.questions);
  const out = { notSubject: [], exempt: [], hardship: [], paths: [], maybe: [], letters: [] };
  const letters = new Set();
  for (const r of eff.rules) {
    const res = evalCond(r.when, answers);
    const unsure = res === UNKNOWN && [...refs(r.when)].some((q) => answers[q] === 'unsure');
    if (r.kind === 'hardship_option') {
      if (r.stateChoice === 'not_adopted') continue;
      if (res === true && r.stateChoice === 'adopted') out.hardship.push(r);
      else if (res === true || unsure) out.maybe.push(r);
      continue;
    }
    if (res === true) {
      if (r.kind === 'not_subject') out.notSubject.push(r);
      else if (r.kind === 'exemption') out.exempt.push(r);
      else if (r.kind === 'compliance_path') out.paths.push(r);
      if (r.letter) letters.add(r.letter);
    } else if (unsure) {
      out.maybe.push(r);
      if (r.letter) letters.add(r.letter);
    }
  }
  const qs = eff.questions.map((q) => q.id);
  const answered = qs.filter((q) => answers[q] !== undefined && answers[q] !== '').length;
  out.answered = answered;
  out.total = qs.length;
  out.letters = [...letters];
  if (out.notSubject.length) out.status = 'not_subject';
  else if (out.exempt.length) out.status = 'likely_exempt';
  else if (out.hardship.length) out.status = 'hardship';
  else if (out.paths.length) out.status = 'path';
  else if (out.maybe.length) out.status = 'check';
  else if (answered < qs.length) out.status = 'incomplete';
  else out.status = 'likely_subject';
  return out;
}

/**
 * How a month the person marked as "exempt or hardship" should count.
 *  'counts'      a federal exemption, or a hardship option this state has adopted
 *  'check'       a hardship option we do not know this state offers, or "Other reason"
 *  'not_offered' a hardship option this state has said it does not offer
 * Only 'counts' makes the month covered; the others are shown with a caveat, so
 * the app never says "covered" on the strength of an option the state may not have.
 */
export function monthReasonStatus(reason, eff) {
  if (!reason) return null;
  const r = (eff && eff.rules ? eff.rules : []).find((x) => x.id === reason);
  if (!r) return 'check';
  if (r.kind === 'exemption') return 'counts';
  if (r.kind === 'hardship_option') {
    if (r.stateChoice === 'adopted') return 'counts';
    if (r.stateChoice === 'not_adopted') return 'not_offered';
    return 'check';
  }
  return 'check';
}

/** A month note with its counting status added (see monthReasonStatus), or null. */
export function rateMonthNote(note, eff) {
  if (!note || typeof note !== 'object' || !note.reason) return null;
  return { ...note, status: monthReasonStatus(note.reason, eff) };
}

// ---------------------------------------------------------------------------
// Validation: used by tests and scripts/validate-rules.mjs so that every rule
// a contributor adds carries a source, a citation and an "as of" date.

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isText = (o) => o && typeof o.en === 'string' && o.en.trim() && typeof o.es === 'string' && o.es.trim();
const isHttps = (u) => typeof u === 'string' && /^https:\/\/[^\s]+$/.test(u);

function checkSources(sources, where, problems) {
  if (!sources || typeof sources !== 'object' || !Object.keys(sources).length) {
    problems.push(`${where}: needs at least one source`);
    return;
  }
  for (const [key, s] of Object.entries(sources)) {
    if (!s.title) problems.push(`${where}: source ${key} needs a title`);
    if (!isHttps(s.url)) problems.push(`${where}: source ${key} needs an https url`);
    if (!isDate(s.accessed)) problems.push(`${where}: source ${key} needs an accessed date (YYYY-MM-DD)`);
  }
}

function checkCited(item, where, sources, problems) {
  if (!item.source || !sources[item.source]) problems.push(`${where}: source "${item.source}" is not defined in sources`);
  if (!isDate(item.as_of)) problems.push(`${where}: needs as_of (YYYY-MM-DD)`);
  if (typeof item.verified !== 'boolean') problems.push(`${where}: needs verified true/false`);
}

function checkCondition(c, where, questionIds, problems) {
  try {
    evalCond(c, {});
  } catch (e) {
    problems.push(`${where}: ${e.message}`);
    return;
  }
  for (const q of refs(c)) if (!questionIds.has(q)) problems.push(`${where}: refers to unknown question "${q}"`);
}

export function validateFederal(f) {
  const problems = [];
  if (f.schema !== 1) problems.push('federal: schema must be 1');
  if (!isText(f.name)) problems.push('federal: name needs en and es');
  if (!isDate(f.as_of)) problems.push('federal: needs as_of');
  checkSources(f.sources, 'federal', problems);
  const sources = f.sources || {};
  checkCited(f.thresholds || {}, 'federal.thresholds', sources, problems);
  if (!(f.thresholds && f.thresholds.hours_per_month > 0 && f.thresholds.income_per_month > 0)) problems.push('federal.thresholds: hours and income must be positive');
  for (const [k, p] of Object.entries(f.provenance || {})) checkCited(p, `federal.provenance.${k}`, sources, problems);
  const qids = new Set();
  for (const q of f.questions || []) {
    if (qids.has(q.id)) problems.push(`question ${q.id}: duplicate id`);
    qids.add(q.id);
    if (!['yesno', 'number'].includes(q.type)) problems.push(`question ${q.id}: type must be yesno or number`);
    if (!isText(q.text)) problems.push(`question ${q.id}: text needs en and es`);
    if (q.help && !isText(q.help)) problems.push(`question ${q.id}: help needs en and es`);
    if (q.type === 'number' && (q.min ?? NUMBER_MIN) >= (q.max ?? NUMBER_MAX)) problems.push(`question ${q.id}: min must be below max`);
    if (q.section && !QUESTION_SECTIONS.includes(q.section)) problems.push(`question ${q.id}: section must be one of ${QUESTION_SECTIONS.join(', ')}`);
  }
  const rids = new Set();
  for (const r of f.rules || []) {
    const where = `rule ${r.id}`;
    if (rids.has(r.id)) problems.push(`${where}: duplicate id`);
    rids.add(r.id);
    if (!RULE_KINDS.includes(r.kind)) problems.push(`${where}: unknown kind ${r.kind}`);
    if (!isText(r.title)) problems.push(`${where}: title needs en and es`);
    if (!isText(r.explain)) problems.push(`${where}: explain needs en and es`);
    if (r.proof && !isText(r.proof)) problems.push(`${where}: proof needs en and es`);
    if (r.letter && !LETTER_IDS.includes(r.letter)) problems.push(`${where}: unknown letter ${r.letter}`);
    if (!r.cite) problems.push(`${where}: needs cite`);
    checkCited(r, where, sources, problems);
    checkCondition(r.when, where, qids, problems);
  }
  return problems;
}

export function validateState(s, federal) {
  const problems = [];
  const where = `state ${s.id || '?'}`;
  if (s.schema !== 1) problems.push(`${where}: schema must be 1`);
  if (!/^[A-Z]{2}$/.test(s.id || '')) problems.push(`${where}: id must be a 2-letter state code`);
  if (!isText(s.name)) problems.push(`${where}: name needs en and es`);
  if (!isText(s.program)) problems.push(`${where}: program needs en and es`);
  if (!isText(s.summary)) problems.push(`${where}: summary needs en and es`);
  if (!['verified', 'partial', 'unverified'].includes(s.status)) problems.push(`${where}: status must be verified, partial or unverified`);
  if (!isDate(s.as_of)) problems.push(`${where}: needs as_of`);
  checkSources(s.sources, where, problems);
  const sources = { ...(federal ? federal.sources : {}), ...(s.sources || {}) };
  if (s.contact && s.contact.url && !isHttps(s.contact.url)) problems.push(`${where}: contact.url must be https`);
  for (const [k, ov] of Object.entries(s.overrides || {})) {
    const w = `${where}.overrides.${k}`;
    if (!OVERRIDE_KEYS.includes(k)) problems.push(`${w}: unknown override key`);
    if (!('value' in ov)) problems.push(`${w}: needs value`);
    if (ov.note && !isText(ov.note)) problems.push(`${w}: note needs en and es`);
    checkCited(ov, w, sources, problems);
    if (k === 'application_lookback') {
      const m = ov.value && ov.value.months;
      if (!(Number.isInteger(m) && m >= 1 && m <= 3)) problems.push(`${w}: months must be 1-3 (federal law)`);
    }
    if (k === 'renewal_review') {
      const v = ov.value || {};
      if (!(Number.isInteger(v.months_required) && v.months_required >= 1)) problems.push(`${w}: months_required must be at least 1`);
      if (!(Number.isInteger(v.window_months) && v.window_months >= v.months_required)) problems.push(`${w}: window_months must be >= months_required`);
    }
    if (k === 'start_date' && !isDate(ov.value)) problems.push(`${w}: value must be YYYY-MM-DD`);
    if (k === 'start_date' && isDate(ov.value) && ov.value > '2028-12-31') problems.push(`${w}: cannot be after 2028-12-31 (federal law)`);
    if (k === 'cure_days' && !(ov.value >= 30)) problems.push(`${w}: cannot be shorter than 30 days (federal law)`);
  }
  const fedRules = new Map(((federal && federal.rules) || []).map((r) => [r.id, r]));
  for (const [id, h] of Object.entries(s.hardship_options || {})) {
    const w = `${where}.hardship_options.${id}`;
    if (federal && fedRules.get(id)?.kind !== 'hardship_option') problems.push(`${w}: not a federal hardship option`);
    if (!HARDSHIP_CHOICES.includes(h.value)) problems.push(`${w}: value must be adopted, not_adopted or unknown`);
    if (h.note && !isText(h.note)) problems.push(`${w}: note needs en and es`);
    checkCited(h, w, sources, problems);
  }
  for (const [id, n] of Object.entries(s.rule_notes || {})) {
    const w = `${where}.rule_notes.${id}`;
    if (federal && !fedRules.has(id)) problems.push(`${w}: no such federal rule`);
    if (!isText(n.note)) problems.push(`${w}: note needs en and es`);
    checkCited(n, w, sources, problems);
  }
  if (s.income_note) {
    if (!isText(s.income_note.note)) problems.push(`${where}.income_note: note needs en and es`);
    checkCited(s.income_note, `${where}.income_note`, sources, problems);
  }
  const qids = new Set(((federal && federal.questions) || []).map((q) => q.id));
  for (const r of s.extra_rules || []) {
    const w = `${where}.extra_rules.${r.id}`;
    if (!RULE_KINDS.includes(r.kind)) problems.push(`${w}: unknown kind`);
    if (!isText(r.title) || !isText(r.explain)) problems.push(`${w}: title and explain need en and es`);
    if (!r.cite) problems.push(`${w}: needs cite`);
    checkCited(r, w, sources, problems);
    if (federal) checkCondition(r.when, w, qids, problems);
  }
  return problems;
}
