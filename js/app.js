// Hours Wallet app controller. Plain DOM, no framework, no network after load.
import { t, setLang, getLang } from './i18n.js';
import * as D from './dates.js';
import * as L from './ledger.js';
import { effectiveRules, screen, validAnswer, rateMonthNote, NUMBER_MIN, NUMBER_MAX } from './rules-engine.js';
import { openStore, requestPersistence } from './store.js';
import { buildPacket, buildBlankLog, money, moneyShort, hrs } from './packet.js';
import { encodeQR, qrSvg } from './qr.js';
import { compressImage, makeDemoImage } from './images.js';
import { makeDemoData } from './demo.js';
import { makeBackup, readBackup, prepareRestore, bytesToBase64 } from './backup.js';
import { jpegInfo } from './pdf.js';
import { APP_URL, REPO_URL, ISSUES_URL, VERSION, sharedHost } from './config.js';
import { LETTER_ORDER } from './templates.js';

const TABS = ['months', 'log', 'screener', 'packet', 'navigator'];
const TAB_ICONS = {
  months: 'M4 5h16v15H4zM4 9h16M9 3v4M15 3v4',
  log: 'M5 4h14v16H5zM8 9h8M8 13h8M8 17h5',
  screener: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM8.5 12l2.5 2.5 4.5-5',
  packet: 'M6 3h9l4 4v14H6zM14 3v5h5M9 13h7M9 17h7',
  navigator: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h2v2h-2zM18 18h2v2h-2zM14 18h2M18 14h2',
};
const TYPE_FIELDS = {
  job: ['date', 'source', 'hours', 'pay', 'notes'],
  gig: ['date', 'source', 'pay', 'expenses', 'hours', 'notes'],
  volunteer: ['date', 'source', 'hours', 'supervisor', 'contact', 'notes'],
  school: ['date', 'source', 'halfTime', 'hours', 'notes'],
  work_program: ['date', 'source', 'hours', 'notes'],
};
const DEFAULT_SETTINGS = Object.freeze({
  lang: '', state: 'US', mode: 'renewal', renewalDate: '', lastRenewalDate: '', applicationDate: '', noticeDate: '',
  name: '', answers: Object.freeze({}), monthNotes: Object.freeze({}), navUrl: '', navOrg: '', packet: null,
});
/**
 * A new settings object with its own answers and notes. Spreading DEFAULT_SETTINGS
 * directly would share those objects, and then "Delete everything" brought the
 * screener answers of a first-time user straight back.
 */
const freshSettings = () => ({ ...DEFAULT_SETTINGS, answers: {}, monthNotes: {} });

const params = new URLSearchParams(location.search);
const S = {
  store: null,
  demo: params.has('demo'),
  selftest: params.has('selftest'),
  todayOverride: D.isISODate(params.get('today')) ? params.get('today') : null,
  rules: { federal: null, states: {}, list: [] },
  settings: freshSettings(),
  entries: [],
  attachments: new Map(),
  tab: 'months',
  month: null,
  formType: 'job',
  editing: null,
  pendingFiles: [],
  removedAtt: new Set(),
  lastPdf: null,
};

const today = () => S.todayOverride || D.todayISO();

// ---------------------------------------------------------------- DOM helpers
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'svg') el.innerHTML = v; // only ever trusted, generated SVG
    else if (typeof v === 'boolean') {
      if (k in el) el[k] = v;
      else el.setAttribute(k, '');
    }
    else el.setAttribute(k, v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid === null || kid === undefined || kid === false) continue;
    el.append(kid instanceof Node ? kid : String(kid));
  }
  return el;
}

function icon(path, cls = 'ico') {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', cls);
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(ns, 'path');
  p.setAttribute('d', path);
  svg.append(p);
  return svg;
}

const $ = (sel, root = document) => root.querySelector(sel);

let toastTimer = null;
function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function field(label, input, help, id) {
  return h('div', { class: 'field' },
    h('label', { for: id }, label),
    input,
    help ? h('p', { class: 'help', id: `${id}-help` }, help) : null);
}

function meter(pct, cls, label) {
  const bar = h('span', { class: 'meter-fill' });
  bar.style.setProperty('--pct', `${Math.round(pct * 100)}%`);
  return h('div', { class: `meter ${cls}`, role: 'meter', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': String(Math.round(pct * 100)), 'aria-label': label }, bar);
}

const fmtHours = (n) => hrs(n);

// ---------------------------------------------------------------- data
function eff() {
  const st = S.settings.state !== 'US' ? S.rules.states[S.settings.state] : null;
  return effectiveRules(S.rules.federal, st || null);
}

async function loadRules() {
  const get = async (p) => {
    const r = await fetch(p);
    if (!r.ok) throw new Error(`${p}: ${r.status}`);
    return r.json();
  };
  const index = await get('rules/index.json');
  S.rules.federal = await get(`rules/${index.federal}`);
  const states = await Promise.all(index.states.map((s) => get(`rules/${s.file}`)));
  for (const s of states) S.rules.states[s.id] = s;
  S.rules.list = states.map((s) => s.id);
}

async function loadData() {
  const saved = await S.store.get('settings', 'settings');
  S.settings = { ...freshSettings(), ...(saved ? saved.value : {}) };
  S.entries = (await S.store.all('entries')).sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
  S.attachments = new Map((await S.store.all('attachments')).map((a) => [a.id, a]));
}

async function saveSettings() {
  await S.store.put('settings', { key: 'settings', value: S.settings });
}

function effectiveRenewal() {
  if (D.isISODate(S.settings.renewalDate)) return { date: S.settings.renewalDate, estimated: false };
  if (D.isISODate(S.settings.lastRenewalDate)) {
    const every = eff().timeline.renewal_every_months || 6;
    return { date: D.addMonthsToDate(S.settings.lastRenewalDate, every), estimated: true };
  }
  return { date: '', estimated: false };
}

function summaries(months) {
  const e = eff();
  const seasonal = S.settings.answers.seasonal === 'yes';
  return months.map((m) => {
    const s = L.summarizeMonth(S.entries, m, e.thresholds, rateMonthNote(S.settings.monthNotes[m], e));
    if (seasonal) {
      s.seasonal = L.seasonalAverage(S.entries, m, e.thresholds);
      if (s.seasonal.met && !s.met) { s.metBy.push('seasonal'); s.met = true; }
    }
    return s;
  });
}

function currentWindow() {
  const r = effectiveRenewal();
  return L.reviewWindow({ mode: S.settings.mode, renewalDate: r.date, applicationDate: S.settings.applicationDate }, eff().timeline);
}

// ---------------------------------------------------------------- shell
function render() {
  setLang(S.settings.lang || 'en');
  document.documentElement.lang = getLang();
  document.title = `${t('app_name')} · ${t('tagline_short')}`;
  const app = $('#app');
  app.replaceChildren(...[
    h('a', { class: 'skip', href: '#main' }, t('skip')),
    renderHeader(),
    S.demo ? h('div', { class: 'demo-banner', role: 'note' }, h('span', {}, t('demo_banner')), h('a', { href: './', class: 'btn btn-small btn-ghost-inv' }, t('demo_exit'))) : null,
    renderTabs(),
    h('main', { id: 'main', tabindex: '-1' }, renderTab()),
    renderFooter(),
    h('div', { id: 'toast', class: 'toast', role: 'status', 'aria-live': 'polite' }),
  ].filter(Boolean));
}

function renderHeader() {
  return h('header', { class: 'topbar' },
    h('div', { class: 'brand' },
      h('img', { src: 'icons/icon.svg', alt: '', width: '32', height: '32' }),
      h('div', {}, h('span', { class: 'brand-name' }, t('app_name')), h('span', { class: 'brand-tag' }, t('tagline_short')))),
    h('div', { class: 'top-actions' },
      h('span', { class: 'badge-private', title: t('privacy_long') }, icon('M12 3l7 3v5c0 4.4-3 8.3-7 10-4-1.7-7-5.6-7-10V6z'), t('privacy_badge')),
      h('button', {
        class: 'btn btn-small btn-ghost', type: 'button', lang: getLang() === 'en' ? 'es' : 'en',
        onclick: async () => { S.settings.lang = getLang() === 'en' ? 'es' : 'en'; await saveSettings(); render(); },
      }, t('lang_toggle'))));
}

function renderTabs() {
  return h('nav', { class: 'tabs', 'aria-label': t('tabs_label') },
    TABS.map((id) => h('a', {
      href: `#${id}`, class: `tab${S.tab === id ? ' active' : ''}`, 'aria-current': S.tab === id ? 'page' : null,
    }, icon(TAB_ICONS[id]), h('span', {}, t(`tab_${id}`)))));
}

function renderFooter() {
  const asOf = S.rules.federal ? D.dateLabel(S.rules.federal.as_of, getLang()) : '';
  return h('footer', { class: 'footer' },
    h('p', { class: 'disclaimer' }, h('strong', {}, t('not_legal_advice_short')), ' ', t('not_legal_advice')),
    h('p', { class: 'footer-links' },
      h('span', {}, t('footer_rules', { date: asOf })), ' · ',
      h('a', { href: REPO_URL, rel: 'noopener' }, t('footer_source')), ' · ',
      h('a', { href: ISSUES_URL, rel: 'noopener' }, t('footer_report')), ' · ',
      h('span', {}, `v${VERSION}`)));
}

function renderTab() {
  switch (S.tab) {
    case 'log': return renderLog();
    case 'screener': return renderScreener();
    case 'packet': return renderPacket();
    case 'navigator': return renderNavigator();
    default: return renderMonths();
  }
}

function go(tab) {
  if (location.hash !== `#${tab}`) location.hash = tab;
  else { S.tab = tab; render(); }
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Months tab
function renderMonths() {
  const wrap = h('div', { class: 'stack' });
  if (!S.entries.length && !S.demo) {
    wrap.append(h('section', { class: 'card hero' },
      h('h1', {}, t('empty_title')),
      h('p', { class: 'lead' }, t('empty_body')),
      h('div', { class: 'row' },
        h('button', { class: 'btn btn-primary', type: 'button', onclick: () => go('log') }, t('empty_start')),
        h('a', { class: 'btn', href: '?demo=1' }, t('empty_demo')),
        h('button', { class: 'btn btn-ghost', type: 'button', onclick: () => go('screener') }, t('empty_screen')))));
  }
  wrap.append(renderDatesCard(), h('div', { id: 'months-dyn', class: 'stack' }, renderMonthsDynamic()), renderDataCard());
  return wrap;
}

function stateOptions() {
  const lang = getLang();
  const opts = [h('option', { value: 'US', selected: S.settings.state === 'US' }, t('state_federal'))];
  const sorted = [...S.rules.list].sort((a, b) => S.rules.states[a].name[lang].localeCompare(S.rules.states[b].name[lang]));
  for (const id of sorted) opts.push(h('option', { value: id, selected: S.settings.state === id }, S.rules.states[id].name[lang]));
  return opts;
}

function renderDatesCard() {
  const set = async (k, v) => {
    S.settings[k] = v;
    await saveSettings();
    $('#months-dyn').replaceChildren(renderMonthsDynamic());
  };
  const dateInput = (id, key) => h('input', { type: 'date', id, value: S.settings[key] || '', max: '2035-12-31', onchange: (e) => set(key, e.target.value) });
  const modeBtn = (mode) => h('button', {
    type: 'button', class: `seg${S.settings.mode === mode ? ' on' : ''}`, 'aria-pressed': String(S.settings.mode === mode),
    onclick: async () => { S.settings.mode = mode; await saveSettings(); render(); },
  }, t(`mode_${mode}`));
  const st = S.settings.state !== 'US' ? S.rules.states[S.settings.state] : null;
  return h('section', { class: 'card' },
    h('h2', {}, t('dates_title')),
    h('div', { class: 'grid2' },
      field(t('state_label'), h('select', { id: 'f-state', onchange: async (e) => { S.settings.state = e.target.value; await saveSettings(); render(); } }, stateOptions()),
        st ? `${st.program[getLang()]} · ${t(`state_status_${st.status}`)}` : t('state_federal_help'), 'f-state'),
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('mode_label')), h('div', { class: 'segmented', role: 'group', 'aria-label': t('mode_label') }, modeBtn('renewal'), modeBtn('application')))),
    S.settings.mode === 'application'
      ? h('div', { class: 'grid2' }, field(t('application_label'), dateInput('f-app', 'applicationDate'), null, 'f-app'))
      : h('div', { class: 'grid2' },
        field(t('renewal_label'), dateInput('f-renewal', 'renewalDate'), t('renewal_help'), 'f-renewal'),
        field(t('last_renewal_label'), dateInput('f-last', 'lastRenewalDate'), t('last_renewal_help'), 'f-last')),
    h('div', { class: 'grid2' },
      field(t('notice_label'), h('div', { class: 'inline' }, dateInput('f-notice', 'noticeDate'),
        S.settings.noticeDate ? h('button', { type: 'button', class: 'btn btn-small btn-ghost', onclick: async () => { S.settings.noticeDate = ''; await saveSettings(); render(); } }, t('notice_clear')) : null), t('notice_help'), 'f-notice')));
}

function renderMonthsDynamic() {
  const frag = document.createDocumentFragment();
  const e = eff();
  const lang = getLang();
  const td = today();

  // Countdown cards
  const cards = h('div', { class: 'grid2' });
  const ren = effectiveRenewal();
  if (S.settings.mode === 'renewal') {
    const days = L.renewalCountdown(ren.date, td);
    cards.append(h('section', { class: 'card stat' },
      h('h3', {}, t('countdown_renewal_title')),
      days === null
        ? h('p', { class: 'muted' }, t('countdown_set_renewal'))
        : [h('p', { class: 'big' }, days > 0 ? t('countdown_days', { n: days }) : days === 0 ? t('countdown_today') : t('countdown_past', { n: -days })),
          h('p', { class: 'muted' }, t('countdown_renewal_sub', { date: D.dateLabel(ren.date, lang, 'long') }), ren.estimated ? ` (${t('estimated')})` : '')]));
  }
  const cure = L.cureWindow(S.settings.noticeDate, td, e.timeline.cure_days);
  if (cure) {
    cards.append(h('section', { class: `card stat cure ${cure.status}` },
      h('h3', {}, t('cure_title')),
      h('p', { class: 'big' }, cure.status === 'closed' ? t('cure_closed_short') : t('cure_days_left', { n: cure.daysLeft })),
      h('p', {}, cure.status === 'closed' ? t('cure_closed') : t('cure_last_day', { date: D.dateLabel(cure.lastDay, lang, 'long') })),
      cure.status !== 'closed' ? h('p', { class: 'muted' }, t('cure_continue')) : null));
  }
  if (cards.childNodes.length) frag.append(cards);

  // Review window
  const win = currentWindow();
  const showMonths = L.monthsToShow(S.entries, S.settings.monthNotes, [D.monthOf(td), ...(win ? win.months : [])]);
  const sums = summaries(showMonths);
  const ws = L.windowStatus(win, sums);
  const prov = e.provenance[S.settings.mode === 'application' ? 'application_lookback' : 'renewal_review'];
  frag.append(h('section', { class: 'card window' },
    h('h2', {}, t('window_title')),
    win
      ? [h('p', { class: 'window-months' }, win.months.map((m) => {
        const s = sums.find((x) => x.month === m);
        const cls = s && s.met ? 'chip-ok' : s && s.exemptUnconfirmed ? 'chip-check' : 'chip-todo';
        return h('span', { class: `chip ${cls}` }, D.monthLabel(m, lang, 'short'), s && s.met ? ' ✓' : s && s.exemptUnconfirmed ? ' ?' : '');
      })),
      h('p', { class: `window-status ${ws.ok ? 'ok' : 'todo'}` },
        h('strong', {}, ws.ok ? t('window_ok') : t('window_short')), ' · ',
        win.required ? (win.consecutive ? t('window_need_all') : t('window_need', { need: win.required, total: win.months.length })) : t('window_need_any', { total: win.months.length }),
        ' · ', t('window_have', { met: ws.met }),
        ws.unconfirmed ? [' · ', h('span', { class: 'warn-text' }, t('window_check', { n: ws.unconfirmed }))] : null),
      ws.assumed ? h('p', { class: 'muted small' }, t('window_assumed')) : null,
      e.timeline.check_every_months ? h('p', { class: 'muted small' }, t('window_check_every', { n: e.timeline.check_every_months })) : null,
      D.isISODate(e.timeline.start_date) && win.months[0] < D.monthOf(e.timeline.start_date)
        ? h('p', { class: 'muted small' }, t('window_before_start', { date: D.dateLabel(e.timeline.start_date, lang, 'long') })) : null,
      prov ? h('p', { class: 'muted small' }, unverifiedTag(prov), prov.note ? prov.note[lang] : '', ' ', sourceLink(prov, e)) : null]
      : h('p', { class: 'muted' }, t(S.settings.mode === 'application' ? 'window_none_application' : 'window_none_renewal'))));

  // Month cards
  const list = h('section', { class: 'stack', 'aria-label': t('months_title') }, h('h2', { class: 'section-title' }, t('months_title')));
  const winSet = new Set(win ? win.months : []);
  for (const s of sums) list.append(monthCard(s, winSet.has(s.month), e));
  frag.append(list);
  return frag;
}

function statusPill(s) {
  let key = 'not_met';
  let cls = 'pill-todo';
  if (s.metBy.includes('exempt')) { key = 'met_exempt'; cls = 'pill-info'; }
  else if (s.metBy.includes('hours')) { key = 'met_hours'; cls = 'pill-ok'; }
  else if (s.metBy.includes('income')) { key = 'met_income'; cls = 'pill-ok'; }
  else if (s.metBy.includes('school')) { key = 'met_school'; cls = 'pill-ok'; }
  else if (s.metBy.includes('seasonal')) { key = 'met_seasonal'; cls = 'pill-ok'; }
  else if (s.exemptUnconfirmed) { key = 'met_exempt_check'; cls = 'pill-todo'; }
  return h('span', { class: `pill ${cls}` }, t(key));
}

function monthCard(s, inWindow, e) {
  const lang = getLang();
  const th = e.thresholds;
  const note = S.settings.monthNotes[s.month] || {};
  const exemptOptions = e.rules.filter((r) => r.kind === 'exemption' || r.kind === 'hardship_option');
  const select = h('select', {
    id: `ex-${s.month}`,
    onchange: async (ev) => {
      const v = ev.target.value;
      if (v) S.settings.monthNotes[s.month] = { reason: v, text: (S.settings.monthNotes[s.month] || {}).text || '' };
      else delete S.settings.monthNotes[s.month];
      await saveSettings();
      $('#months-dyn').replaceChildren(renderMonthsDynamic());
    },
  }, h('option', { value: '' }, t('exempt_none')),
  exemptOptions.map((r) => {
    // Say up front when the state may not offer a hardship option.
    const suffix = r.kind !== 'hardship_option' || r.stateChoice === 'adopted' ? ''
      : ` (${t(r.stateChoice === 'not_adopted' ? 'exempt_opt_not_offered' : 'exempt_opt_check')})`;
    return h('option', { value: r.id, selected: note.reason === r.id }, r.title[lang] + suffix);
  }),
  h('option', { value: 'other', selected: note.reason === 'other' }, t('exempt_other_opt')));
  // Only when the mark is what would decide the month; a month met by hours or income needs no caveat.
  const caveat = s.exemptUnconfirmed && !s.met
    ? h('p', { class: 'small warn-text' }, t(s.exemptUnconfirmed === 'not_offered' ? 'exempt_not_offered_note' : 'exempt_check_note'))
    : null;
  const noteInput = note.reason ? h('input', {
    type: 'text', value: note.text || '', placeholder: t('exempt_text_ph'), 'aria-label': t('exempt_text_ph'), maxlength: '140',
    onchange: async (ev) => { S.settings.monthNotes[s.month].text = ev.target.value; await saveSettings(); },
  }) : null;

  const toGo = s.met ? null : h('p', { class: 'to-go' }, t('to_go', { hours: fmtHours(s.hoursShort), money: money(s.incomeShort) }));
  return h('article', { class: `card month${inWindow ? ' in-window' : ''}${s.met ? ' is-met' : ''}` },
    h('header', { class: 'month-head' },
      h('div', {}, h('h3', {}, D.monthLabel(s.month, lang)), inWindow ? h('span', { class: 'tag' }, t('month_in_window')) : null),
      statusPill(s)),
    h('div', { class: 'meters' },
      h('div', { class: 'meter-row' },
        h('div', { class: 'meter-label' }, h('span', {}, t('path_hours')), h('span', { class: 'num' }, t('meter_hours', { have: fmtHours(s.hours.total), need: th.hours_per_month }))),
        meter(s.hoursPct, 'm-hours', t('path_hours'))),
      h('div', { class: 'meter-or', 'aria-hidden': 'true' }, t('or')),
      h('div', { class: 'meter-row' },
        h('div', { class: 'meter-label' }, h('span', {}, t('path_income')), h('span', { class: 'num' }, t('meter_income', { have: money(s.income.total), need: moneyShort(th.income_per_month) }))),
        meter(s.incomePct, 'm-income', t('path_income')))),
    toGo,
    s.income.gigGross > 0 ? h('p', { class: 'muted small' }, t('gig_note', { gross: money(s.income.gigGross), net: money(s.income.gigNet) })) : null,
    s.halfTime ? h('p', { class: 'muted small' }, t('school_note')) : null,
    s.seasonal ? h('p', { class: 'muted small' }, t('seasonal_avg', { money: money(s.seasonal.average) })) : null,
    h('p', { class: 'month-meta' },
      t('entries_count', { n: s.entryCount }), ' · ', t('proofs_count', { n: s.withProof }),
      s.missingProof ? [' · ', h('span', { class: 'warn-text' }, t('missing_proof', { n: s.missingProof }))] : null),
    h('div', { class: 'month-actions' },
      h('button', { type: 'button', class: 'btn btn-small', onclick: () => { S.month = s.month; go('log'); } }, t('open_log')),
      h('details', { class: 'exempt', open: Boolean(note.reason) },
        h('summary', {}, t('exempt_label')),
        h('div', { class: 'inline' }, select, noteInput),
        caveat)));
}

/** "needs review" tag for any state value or rule marked verified: false. */
function unverifiedTag(item) {
  return item && item.verified === false ? [h('span', { class: 'tag tag-warn' }, t('unverified_tag')), ' '] : null;
}

function sourceLink(item, e) {
  const src = item && e.sources[item.source];
  if (!src) return null;
  return h('a', { href: src.url, rel: 'noopener', class: 'src' }, `${t('source_label')}: ${src.title}`, item.as_of ? `, ${t('as_of', { date: item.as_of })}` : '');
}

/** True when anything at all is saved: entries, photos, screener answers, a name, dates, notes. */
function hasStoredData() {
  if (S.entries.length || S.attachments.size) return true;
  return Object.keys(DEFAULT_SETTINGS).some((k) => k !== 'lang' && JSON.stringify(S.settings[k] ?? null) !== JSON.stringify(DEFAULT_SETTINGS[k] ?? null));
}

function sharedOriginNote() {
  const host = sharedHost(location);
  return host ? h('p', { class: 'small warn-text shared-origin' }, t('privacy_shared_origin', { host })) : null;
}

function renderDataCard() {
  const fileInput = h('input', { type: 'file', accept: 'application/json,.json', class: 'visually-hidden', id: 'restore-file', onchange: (e) => restore(e.target.files[0], e.target) });
  return h('section', { class: 'card data' },
    h('h2', {}, t('data_title')),
    h('p', { class: 'muted' }, t('data_body')),
    S.store.kind === 'memory' ? h('p', { class: 'warn-text' }, t('storage_kind_memory')) : null,
    sharedOriginNote(),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: backup }, t('backup')),
      h('label', { class: 'btn', for: 'restore-file' }, t('restore')), fileInput,
      hasStoredData() ? h('button', { type: 'button', class: 'btn btn-danger', onclick: deleteAll }, t('delete_all')) : null));
}

async function backup() {
  const obj = await makeBackup({ entries: S.entries, attachments: [...S.attachments.values()], settings: S.settings });
  const bytes = new TextEncoder().encode(JSON.stringify(obj));
  download(bytes, `hours-wallet-backup-${today()}.json`, 'application/json');
}

async function writeAll(entries, attachments, settings) {
  for (const s of ['entries', 'attachments']) await S.store.clear(s);
  for (const en of entries) await S.store.put('entries', en);
  for (const a of attachments) await S.store.put('attachments', a);
  await S.store.put('settings', { key: 'settings', value: settings });
}

async function restore(file, input) {
  if (input) input.value = ''; // so picking the same file again still fires onchange
  if (!file) return;
  // 1. Read and check EVERYTHING before touching the current log.
  let data;
  try {
    data = prepareRestore(JSON.parse(await file.text()));
  } catch {
    toast(t('restore_failed'));
    return;
  }
  // 2. Ask first: a restore replaces what is on this device.
  if (!confirm(t('restore_confirm', { n: data.entries.length, photos: data.attachments.length, current: S.entries.length }))) return;
  // 3. Replace. If writing fails part-way, put the previous data back.
  const before = { entries: S.entries.slice(), attachments: [...S.attachments.values()], settings: { ...S.settings } };
  const next = { ...freshSettings(), ...data.settings, lang: data.settings.lang || S.settings.lang };
  try {
    await writeAll(data.entries, data.attachments, next);
  } catch {
    try { await writeAll(before.entries, before.attachments, before.settings); } catch { /* nothing more we can do */ }
    await loadData();
    render();
    toast(t('restore_write_failed'));
    return;
  }
  await loadData();
  render();
  toast(t('restore_done'));
}

async function deleteAll() {
  if (!confirm(t('delete_all_confirm'))) return;
  for (const s of ['entries', 'attachments', 'settings']) await S.store.clear(s);
  const lang = S.settings.lang;
  S.settings = { ...freshSettings(), lang };
  await saveSettings();
  await loadData();
  render();
  toast(t('deleted'));
}

// ---------------------------------------------------------------- Log tab
function renderLog() {
  if (!S.month) S.month = D.monthOf(today());
  const lang = getLang();
  const e = eff();
  const s = summaries([S.month])[0];
  const nav = h('div', { class: 'month-nav' },
    h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t('prev_month'), onclick: () => { S.month = D.addMonths(S.month, -1); render(); } }, '‹'),
    h('h1', {}, D.monthLabel(S.month, lang)),
    h('button', { type: 'button', class: 'btn btn-icon', 'aria-label': t('next_month'), onclick: () => { S.month = D.addMonths(S.month, 1); render(); } }, '›'));
  const summary = h('div', { class: 'card compact' },
    h('div', { class: 'month-head' }, h('p', { class: 'num-line' },
      t('meter_hours', { have: fmtHours(s.hours.total), need: e.thresholds.hours_per_month }), h('span', { class: 'muted' }, ` ${t('or')} `),
      t('meter_income', { have: money(s.income.total), need: moneyShort(e.thresholds.income_per_month) })), statusPill(s)),
    h('div', { class: 'meters two' }, meter(s.hoursPct, 'm-hours', t('path_hours')), meter(s.incomePct, 'm-income', t('path_income'))));

  const list = S.entries.filter((x) => D.monthOf(x.date) === S.month).sort((a, b) => a.date.localeCompare(b.date));
  return h('div', { class: 'stack' },
    nav, summary,
    renderEntryForm(),
    h('section', { class: 'stack', 'aria-label': t('log_title') },
      list.length ? list.map(entryCard) : h('p', { class: 'muted center' }, t('no_entries_month'))));
}

function inputFor(name, type, entry) {
  const v = entry ? entry[name] : '';
  const id = `f-${name}`;
  switch (name) {
    case 'date': {
      const def = entry ? entry.date : (S.month === D.monthOf(today()) ? today() : `${S.month}-01`);
      return field(t('f_date'), h('input', { id, name, type: 'date', required: true, value: def, min: L.MIN_DATE, max: L.MAX_DATE }), null, id);
    }
    case 'source':
      return field(t(`f_source_${type}`), h('input', { id, name, type: 'text', required: true, maxlength: '120', value: v || '', placeholder: t(`ph_source_${type}`), autocomplete: 'off', list: 'sources-list' }), null, id);
    case 'hours':
      return field(t(type === 'gig' ? 'f_hours_gig' : type === 'school' ? 'f_hours_school' : 'f_hours'), h('input', { id, name, type: 'number', inputmode: 'decimal', min: '0', max: String(L.MAX_HOURS), step: '0.25', value: v || '' }), null, id);
    case 'pay':
      return field(t(`f_pay_${type}`), h('input', { id, name, type: 'number', inputmode: 'decimal', min: '0', max: String(L.MAX_AMOUNT), step: '0.01', value: v || '' }), null, id);
    case 'expenses':
      return field(t('f_expenses'), h('input', { id, name, type: 'number', inputmode: 'decimal', min: '0', max: String(L.MAX_AMOUNT), step: '0.01', value: v || '' }), t('f_expenses_help'), id);
    case 'halfTime':
      return h('label', { class: 'check' }, h('input', { type: 'checkbox', name, id, checked: Boolean(entry && entry.halfTime) }), h('span', {}, t('f_halftime')));
    case 'supervisor':
      return field(t('f_supervisor'), h('input', { id, name, type: 'text', maxlength: '120', value: v || '', autocomplete: 'off' }), null, id);
    case 'contact':
      return field(t('f_contact'), h('input', { id, name, type: 'text', maxlength: '120', value: v || '', autocomplete: 'off' }), null, id);
    case 'notes':
      return field(t('f_notes'), h('textarea', { id, name, rows: '2', maxlength: '500' }, v || ''), null, id);
    default:
      return null;
  }
}

function renderEntryForm() {
  const entry = S.editing;
  const type = entry ? entry.type : S.formType;
  const sources = [...new Set(S.entries.filter((x) => x.type === type).map((x) => x.source))].slice(0, 20);
  const thumbs = h('div', { class: 'thumbs' });
  const drawThumbs = () => {
    thumbs.replaceChildren(
      ...(entry ? entry.attachmentIds.filter((id) => !S.removedAtt.has(id) && S.attachments.has(id)).map((id) => thumb(URL.createObjectURL(S.attachments.get(id).blob), () => { S.removedAtt.add(id); drawThumbs(); })) : []),
      ...S.pendingFiles.map((f, i) => thumb(URL.createObjectURL(f), () => { S.pendingFiles.splice(i, 1); drawThumbs(); })));
  };
  drawThumbs();
  const errors = h('div', { class: 'form-errors', role: 'alert' });
  thumbs.redraw = drawThumbs;
  const form = h('form', {
    class: 'card entry-form', novalidate: true,
    onsubmit: async (ev) => { ev.preventDefault(); await saveEntry(ev.target, errors); },
  },
  h('h2', {}, entry ? t('edit_entry') : t('add_entry')),
  h('div', { class: 'type-chips', role: 'radiogroup', 'aria-label': t('f_type') },
    L.ENTRY_TYPES.map((tp) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(tp === type), class: `chip-btn${tp === type ? ' on' : ''}`, disabled: Boolean(entry) && tp !== type,
      onclick: () => { S.formType = tp; render(); setTimeout(() => $('#f-source')?.focus(), 0); },
    }, t(`type_${tp}`)))),
  h('p', { class: 'help' }, t(`type_${type}_help`)),
  h('div', { class: 'grid2' }, TYPE_FIELDS[type].filter((n) => n !== 'notes').map((n) => inputFor(n, type, entry))),
  inputFor('notes', type, entry),
  h('datalist', { id: 'sources-list' }, sources.map((src) => h('option', { value: src }))),
  h('div', { class: 'field' },
    h('span', { class: 'label' }, t('f_photos')),
    h('label', { class: 'btn btn-small photo-btn', for: 'f-photos' }, icon('M4 7h4l2-2h4l2 2h4v12H4zM12 17a4 4 0 100-8 4 4 0 000 8z'), t('f_add_photo')),
    h('input', {
      id: 'f-photos', type: 'file', accept: 'image/*', multiple: true, class: 'visually-hidden',
      onchange: (ev) => { S.pendingFiles.push(...ev.target.files); ev.target.value = ''; drawThumbs(); },
    }),
    thumbs,
    h('p', { class: 'help' }, t('f_photos_help'))),
  errors,
  h('div', { class: 'row' },
    h('button', { type: 'submit', class: 'btn btn-primary' }, entry ? t('save_changes') : t('save')),
    entry ? h('button', { type: 'button', class: 'btn btn-ghost', onclick: () => { S.editing = null; S.pendingFiles = []; S.removedAtt.clear(); render(); } }, t('cancel')) : null));
  return form;
}

function thumb(url, onRemove) {
  return h('div', { class: 'thumb' },
    h('img', { src: url, alt: t('photo_alt') }),
    h('button', { type: 'button', class: 'thumb-x', 'aria-label': t('remove_photo'), onclick: onRemove }, '×'));
}

async function saveEntry(form, errorsEl) {
  const fd = new FormData(form);
  const prev = S.editing;
  const type = prev ? prev.type : S.formType;
  const raw = {
    id: prev ? prev.id : L.newId('e'),
    type,
    date: fd.get('date'),
    source: fd.get('source'),
    hours: fd.get('hours'),
    pay: fd.get('pay'),
    expenses: fd.get('expenses'),
    halfTime: fd.get('halfTime') === 'on',
    supervisor: fd.get('supervisor'),
    contact: fd.get('contact'),
    notes: fd.get('notes'),
    attachmentIds: prev ? prev.attachmentIds.filter((id) => !S.removedAtt.has(id)) : [],
    createdAt: prev ? prev.createdAt : undefined,
    demo: prev ? prev.demo : false,
  };
  const { errors, warnings, negative } = L.checkForm({ ...raw, attachmentIds: [...raw.attachmentIds, ...S.pendingFiles.map(() => 'pending')] });
  if (errors.length) {
    errorsEl.replaceChildren(...errors.map((c) => h('p', {}, t(`err_${c}`))));
    const first = errors[0];
    form.querySelector(first === 'negative' ? `#f-${negative[0]}` : first === 'date' || first === 'date_range' ? '#f-date' : first === 'source' ? '#f-source' : first === 'amount_too_big' ? '#f-pay, #f-expenses' : '#f-hours, #f-pay')?.focus();
    return;
  }
  const btn = form.querySelector('[type=submit]');
  const label = btn.textContent;
  btn.disabled = true;
  if (S.pendingFiles.length) btn.textContent = t('adding_photos');
  // 1. Shrink every new photo in memory first. If one cannot be read (for
  //    example a HEIC photo in a browser that cannot open HEIC), stop here
  //    before anything is saved, say which photo, and drop it from the list.
  const shrunk = [];
  for (const f of S.pendingFiles.slice()) {
    try {
      shrunk.push(await compressImage(f));
    } catch {
      S.pendingFiles = S.pendingFiles.filter((x) => x !== f);
      form.querySelector('.thumbs')?.redraw?.();
      btn.disabled = false;
      btn.textContent = label;
      errorsEl.replaceChildren(h('p', {}, t('err_photo_decode', { name: f.name || t('photo_alt') })));
      return;
    }
  }
  // 2. Save photos, then the entry. If saving fails, remove the photos just written.
  const written = [];
  try {
    for (const img of shrunk) {
      const att = { id: L.newId('a'), entryId: raw.id, blob: img.blob, width: img.width, height: img.height, createdAt: new Date().toISOString() };
      await S.store.put('attachments', att);
      written.push(att);
      raw.attachmentIds.push(att.id);
    }
    const entry = L.cleanEntry(raw);
    await S.store.put('entries', entry);
    for (const att of written) S.attachments.set(att.id, att);
    for (const id of S.removedAtt) { await S.store.del('attachments', id).catch(() => {}); S.attachments.delete(id); }
    S.entries = [entry, ...S.entries.filter((x) => x.id !== entry.id)].sort((a, b) => b.date.localeCompare(a.date));
    S.month = D.monthOf(entry.date);
    S.editing = null;
    S.pendingFiles = [];
    S.removedAtt.clear();
    if (S.entries.length === 1) requestPersistence();
    render();
    const tip = warnings.filter((w) => w !== 'no_proof' || !entry.attachmentIds.length).map((w) => t(`warn_${w}`))[0];
    toast(tip ? `${t('saved')} ${tip}` : t('saved'));
  } catch {
    for (const att of written) await S.store.del('attachments', att.id).catch(() => {});
    btn.disabled = false;
    btn.textContent = label;
    errorsEl.replaceChildren(h('p', {}, t('err_save_failed')));
  }
}

function entryCard(en) {
  const lang = getLang();
  const amounts = [];
  if (en.hours) amounts.push(t('hours_short', { n: fmtHours(en.hours) }));
  if (en.pay) amounts.push(money(en.pay));
  if (en.expenses) amounts.push(t('minus_expenses', { money: money(en.expenses) }));
  if (en.halfTime) amounts.push(t('entry_halftime'));
  const atts = en.attachmentIds.filter((id) => S.attachments.has(id));
  return h('article', { class: `card entry type-${en.type}` },
    h('div', { class: 'entry-main' },
      h('div', { class: 'entry-date' }, D.dateLabel(en.date, lang, 'medium')),
      h('div', { class: 'entry-body' },
        h('p', { class: 'entry-title' }, h('span', { class: `type-dot t-${en.type}` }), en.source),
        h('p', { class: 'entry-sub' }, t(`type_${en.type}`), ' · ', amounts.join(' · ')),
        en.supervisor || en.contact ? h('p', { class: 'muted small' }, t('pdf_supervisor', { name: [en.supervisor, en.contact].filter(Boolean).join(', ') })) : null,
        en.notes ? h('p', { class: 'muted small' }, en.notes) : null,
        atts.length ? h('div', { class: 'thumbs small' }, atts.map((id) => h('img', { src: URL.createObjectURL(S.attachments.get(id).blob), alt: t('photo_alt') }))) : h('p', { class: 'warn-text small' }, t('warn_no_proof')))),
    h('div', { class: 'entry-actions' },
      h('button', { type: 'button', class: 'btn btn-small btn-ghost', onclick: () => { S.editing = en; S.pendingFiles = []; S.removedAtt.clear(); render(); $('.entry-form')?.scrollIntoView({ behavior: 'smooth' }); } }, t('edit')),
      h('button', { type: 'button', class: 'btn btn-small btn-ghost danger', onclick: () => deleteEntry(en) }, t('delete'))));
}

async function deleteEntry(en) {
  if (!confirm(t('delete_confirm'))) return;
  for (const id of en.attachmentIds) { await S.store.del('attachments', id); S.attachments.delete(id); }
  await S.store.del('entries', en.id);
  S.entries = S.entries.filter((x) => x.id !== en.id);
  render();
  toast(t('deleted'));
}

// ---------------------------------------------------------------- Screener tab
function renderScreener() {
  const e = eff();
  const lang = getLang();
  const results = h('div', { id: 'screen-results' }, renderResults(e));
  const topStatus = () => {
    const r = screen(S.settings.answers, eff());
    return h('button', {
      type: 'button', class: `status-line st-${r.status}`,
      onclick: () => $('#screen-results-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    }, t(`st_${r.status}`), ' ', h('span', { class: 'see' }, t('see_details')));
  };
  const top = h('div', { class: 'mobile-only', id: 'screen-top' }, topStatus());
  let lastSection = null;
  const qs = [];
  for (const q of e.questions) {
    if (q.section && q.section !== lastSection) {
      lastSection = q.section;
      qs.push(h('h2', { class: 'q-section' }, t(`sec_${q.section}`)));
    }
    qs.push(questionBlock(q, lang, async () => {
      $('#screen-results').replaceChildren(renderResults(eff()));
      $('#screen-top').replaceChildren(topStatus());
    }));
  }
  return h('div', { class: 'screener-layout' },
    h('section', { class: 'card' },
      h('h1', {}, t('screener_title')),
      h('p', { class: 'lead' }, t('screener_intro')),
      h('p', { class: 'muted small' }, t('screener_state', { state: e.state ? e.state.name[lang] : t('state_federal') }), ' · ',
        h('a', { href: '#months' }, t('change_state'))),
      top,
      h('div', { class: 'questions' }, qs),
      h('button', { type: 'button', class: 'btn btn-ghost', onclick: async () => { S.settings.answers = {}; await saveSettings(); render(); } }, t('reset_answers'))),
    h('aside', { class: 'card results-card', id: 'screen-results-card', 'aria-live': 'polite' }, results));
}

function questionBlock(q, lang, onChange) {
  const val = S.settings.answers[q.id];
  {
    const update = async (v) => {
      S.settings.answers[q.id] = v;
      await saveSettings();
      await onChange();
    };
    let control;
    if (q.type === 'number') {
      const min = q.min ?? NUMBER_MIN;
      const max = q.max ?? NUMBER_MAX;
      const err = h('p', { class: 'help warn-text', id: `q-${q.id}-err`, role: 'alert' });
      const input = h('input', {
        type: 'number', id: `q-${q.id}`, min: String(min), max: String(max), step: '1', inputmode: 'numeric', value: validAnswer(q, val) ? val : '', placeholder: t('age_ph'), class: 'age-input',
        onchange: (ev) => {
          const v = ev.target.value.trim();
          // A typo such as -5 or 200 is not saved: the screener treats it as unanswered.
          const ok = v === '' || validAnswer(q, v);
          err.textContent = ok ? '' : t('err_number_range', { min, max });
          ev.target.setAttribute('aria-invalid', ok ? 'false' : 'true');
          update(ok ? v : '');
        },
      });
      control = h('div', {}, input, err);
    } else {
      control = h('div', { class: 'segmented', role: 'radiogroup', 'aria-labelledby': `q-${q.id}-label` },
        ['yes', 'no', 'unsure'].map((opt) => h('label', { class: `seg${val === opt ? ' on' : ''}` },
          h('input', {
            type: 'radio', name: `q-${q.id}`, value: opt, checked: val === opt, class: 'visually-hidden',
            onchange: (ev) => {
              ev.target.closest('.segmented').querySelectorAll('.seg').forEach((l) => l.classList.toggle('on', l.contains(ev.target)));
              update(opt);
            },
          }), t(opt === 'unsure' ? 'unsure' : opt))));
    }
    return h('div', { class: 'question' },
      h('p', { class: 'q-text', id: `q-${q.id}-label` }, q.type === 'number' ? h('label', { for: `q-${q.id}` }, q.text[lang]) : q.text[lang]),
      q.help ? h('p', { class: 'help' }, q.help[lang]) : null,
      control);
  }
}

function renderResults(e) {
  const lang = getLang();
  const r = screen(S.settings.answers, e);
  const group = (key, items, cls) => items.length ? h('div', { class: `rgroup ${cls}` },
    h('h3', {}, t(key)),
    items.map((rule) => h('div', { class: 'rule' },
      h('p', { class: 'rule-title' }, rule.title[lang], rule.verified === false ? h('span', { class: 'tag tag-warn' }, t('unverified_tag')) : null),
      h('p', { class: 'small' }, rule.explain[lang]),
      rule.kind === 'hardship_option' && rule.stateChoice !== 'adopted' ? h('p', { class: 'small warn-text' }, t('state_option_unknown')) : null,
      rule.stateNote ? h('p', { class: 'small state-note' }, h('strong', {}, `${e.state ? e.state.name[lang] : ''}: `), unverifiedTag(rule.stateNote), rule.stateNote.note ? rule.stateNote.note[lang] : '', ' ', sourceLink(rule.stateNote, e)) : null,
      rule.proof ? h('p', { class: 'small' }, h('strong', {}, `${t('proof_label')} `), rule.proof[lang]) : null,
      rule.letter ? h('p', { class: 'small' }, h('strong', {}, `${t('letter_label')} `), t(`letter_${rule.letter}`)) : null,
      h('p', { class: 'small cite' }, sourceLink(rule, e), ` (${rule.cite})`)))) : null;
  return h('div', {},
    h('h2', {}, t('result_title')),
    h('p', { class: `status-line st-${r.status}` }, t(`st_${r.status}`)),
    h('p', { class: 'muted small' }, t('answered', { n: r.answered, total: r.total })),
    group('group_not_subject', r.notSubject, 'g-info'),
    group('group_exempt', r.exempt, 'g-ok'),
    group('group_hardship', r.hardship, 'g-ok'),
    group('group_paths', r.paths, 'g-ok'),
    group('group_maybe', r.maybe, 'g-check'),
    e.state ? h('div', { class: 'state-box' },
      h('h3', {}, e.state.name[lang], ' · ', e.state.program[lang]),
      h('p', { class: 'small' }, e.state.summary[lang]),
      e.state.income_note ? h('p', { class: 'small' }, unverifiedTag(e.state.income_note), e.state.income_note.note[lang]) : null,
      e.state.contact ? h('p', { class: 'small' }, h('a', { href: e.state.contact.url, rel: 'noopener' }, e.state.contact.label[lang]), e.state.contact.phone ? ` · ${e.state.contact.phone}` : '') : null) : null,
    h('p', { class: 'small muted' }, t('not_legal_advice')),
    // An exemption with no letter in this app (for example tribal or veteran) and
    // nothing logged would lead to an empty packet, so explain instead.
    !r.letters.length && r.exempt.length && !availableMonths().length ? h('p', { class: 'small no-letter' }, t('go_packet_no_letter')) : null,
    r.letters.length || (r.exempt.length && availableMonths().length) ? h('button', {
      type: 'button', class: 'btn btn-primary',
      onclick: async () => {
        // Make sure the letters the screener suggests are ticked, even if the
        // packet settings were made before these answers.
        const p = packetPrefs();
        p.letters = [...new Set([...p.letters, ...r.letters])];
        await saveSettings();
        go('packet');
      },
    }, t('go_packet')) : null);
}

// ---------------------------------------------------------------- Packet tab
function availableMonths() {
  return L.monthsToShow(S.entries, S.settings.monthNotes).sort();
}

function suggestedLetters(months) {
  const set = new Set(screen(S.settings.answers, eff()).letters);
  const types = new Set(S.entries.filter((x) => months.includes(D.monthOf(x.date))).map((x) => x.type));
  if (types.has('job')) set.add('employer_hours');
  if (types.has('gig')) set.add('gig_self_attestation');
  if (types.has('volunteer')) set.add('volunteer_supervisor');
  if (types.has('school')) set.add('school_enrollment');
  return set;
}

function packetPrefs() {
  const avail = availableMonths();
  const win = currentWindow();
  const preset = S.settings.packet;
  if (!preset || !Array.isArray(preset.months)) {
    // A preset may set only some choices (the demo sets lang: 'both').
    const pre = preset && typeof preset === 'object' ? preset : {};
    let months = win ? win.months.filter((m) => avail.includes(m)) : [];
    if (!months.length) months = avail.slice(-3);
    S.settings.packet = {
      months,
      lang: ['en', 'es', 'both'].includes(pre.lang) ? pre.lang : getLang(),
      letters: Array.isArray(pre.letters) ? pre.letters : [...suggestedLetters(months)],
      photos: pre.photos !== false,
    };
  }
  S.settings.packet.months = S.settings.packet.months.filter((m) => avail.includes(m));
  return S.settings.packet;
}

function renderPacket() {
  const lang = getLang();
  const p = packetPrefs();
  const avail = availableMonths();
  const suggested = suggestedLetters(p.months);
  const save = () => saveSettings();
  const status = h('div', { id: 'packet-status', role: 'status', 'aria-live': 'polite' });
  const monthsBox = avail.length
    ? h('div', { class: 'checks' }, avail.slice().reverse().map((m) => h('label', { class: 'check' },
      h('input', { type: 'checkbox', checked: p.months.includes(m), onchange: (ev) => { p.months = ev.target.checked ? [...p.months, m] : p.months.filter((x) => x !== m); save(); } }),
      h('span', {}, D.monthLabel(m, lang)))))
    : h('p', { class: 'muted' }, t('p_months_none'), ' ', h('a', { href: '#months' }, t('p_months_none_link')));
  const win = currentWindow();
  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('h1', {}, t('packet_title')),
      h('p', { class: 'lead' }, t('packet_intro'))),
    h('section', { class: 'card' },
      h('h2', {}, t('p_months')),
      win ? h('button', { type: 'button', class: 'btn btn-small btn-ghost', onclick: () => { p.months = win.months.filter((m) => avail.includes(m)); save(); render(); } }, t('p_window_months')) : null,
      monthsBox),
    h('section', { class: 'card grid2' },
      h('div', { class: 'field' }, h('span', { class: 'label' }, t('p_lang')),
        h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('p_lang') }, ['en', 'es', 'both'].map((lg) => h('label', { class: `seg${p.lang === lg ? ' on' : ''}` },
          h('input', { type: 'radio', name: 'p-lang', value: lg, checked: p.lang === lg, class: 'visually-hidden', onchange: () => { p.lang = lg; save(); render(); } }),
          lg === 'en' ? 'English' : lg === 'es' ? 'Español' : t('p_lang_both'))))),
      field(t('p_name'), h('input', { id: 'p-name', type: 'text', maxlength: '80', value: S.settings.name || '', autocomplete: 'name', onchange: (ev) => { S.settings.name = ev.target.value; save(); } }), t('p_name_help'), 'p-name'),
      h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: p.photos, onchange: (ev) => { p.photos = ev.target.checked; save(); } }), h('span', {}, t('p_photos')))),
    h('section', { class: 'card' },
      h('h2', {}, t('p_letters')),
      h('div', { class: 'checks' }, LETTER_ORDER.map((id) => h('label', { class: 'check' },
        h('input', { type: 'checkbox', checked: p.letters.includes(id), onchange: (ev) => { p.letters = ev.target.checked ? [...p.letters, id] : p.letters.filter((x) => x !== id); save(); } }),
        h('span', {}, t(`letter_${id}`), suggested.has(id) ? h('span', { class: 'tag' }, t('p_recommended')) : null))))),
    h('section', { class: 'card make-action' },
      h('button', { type: 'button', class: 'btn btn-primary btn-big', onclick: makePacket }, icon(TAB_ICONS.packet), t('p_make')),
      !p.months.length ? h('p', { class: 'muted small' }, t('p_letters_only_hint')) : null,
      status));
}

async function imageMap(entries, months) {
  const images = new Map();
  for (const en of entries) {
    if (!months.includes(D.monthOf(en.date))) continue;
    for (const id of en.attachmentIds) {
      const a = S.attachments.get(id);
      if (!a) continue;
      const bytes = new Uint8Array(await a.blob.arrayBuffer());
      try {
        const info = jpegInfo(bytes);
        images.set(id, { bytes, width: info.width, height: info.height });
      } catch { /* skip non-JPEG */ }
    }
  }
  return images;
}

async function packetBytes(p) {
  const e = eff();
  const months = [...p.months].sort();
  const images = p.photos ? await imageMap(S.entries, months) : new Map();
  return buildPacket({
    lang: p.lang, eff: e, entries: S.entries, notes: S.settings.monthNotes, months, letters: p.letters, images,
    screenResult: screen(S.settings.answers, e), name: S.settings.name, today: today(), seasonal: S.settings.answers.seasonal === 'yes',
  });
}

async function makePacket() {
  const p = packetPrefs();
  const status = $('#packet-status');
  // With no months picked, a packet of letters alone is still useful: an exempt
  // parent or a medically frail person may need only one letter.
  if (!p.months.length && !p.letters.length) { status.textContent = t('p_pick_something'); return; }
  status.textContent = t('p_making');
  try {
    const res = await packetBytes(p);
    const name = `hours-wallet-packet-${today()}.pdf`;
    const url = download(res.bytes, name, 'application/pdf');
    status.replaceChildren(
      h('p', { class: 'ok-text' }, t('p_ready', { size: `${Math.max(1, Math.round(res.bytes.length / 1024))} KB`, pages: res.pages })),
      h('div', { class: 'row' },
        h('a', { class: 'btn btn-small', href: url, download: name }, t('p_download')),
        h('a', { class: 'btn btn-small btn-ghost', href: url, target: '_blank', rel: 'noopener' }, t('p_open'))));
  } catch (err) {
    status.textContent = t('p_error', { msg: err.message || String(err) });
  }
}

function download(bytes, name, type) {
  if (S.lastPdf) URL.revokeObjectURL(S.lastPdf);
  const url = URL.createObjectURL(new Blob([bytes], { type }));
  S.lastPdf = url;
  if (!S.selftest) {
    const a = h('a', { href: url, download: name, class: 'visually-hidden' });
    document.body.append(a);
    a.click();
    a.remove();
  }
  return url;
}

// ---------------------------------------------------------------- Navigator tab
function defaultAppUrl() {
  const local = /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) || location.protocol === 'file:';
  return local ? APP_URL : `${location.origin}${location.pathname}`;
}

function renderNavigator() {
  const url = S.settings.navUrl || defaultAppUrl();
  const qrBox = h('div', { class: 'qr', svg: qrSvg(encodeQR(url), { label: t('nav_qr_alt') }) });
  const lang = getLang();
  let blankLang = lang;
  let blankPages = 1;
  const status = h('div', { role: 'status', 'aria-live': 'polite' });
  return h('div', { class: 'stack' },
    h('section', { class: 'card' },
      h('h1', {}, t('nav_title')),
      h('p', { class: 'lead' }, t('nav_intro')),
      h('p', { class: 'muted small' }, t('nav_privacy')),
      sharedOriginNote()),
    h('div', { class: 'grid2' },
      h('section', { class: 'card center' },
        h('h2', {}, t('nav_qr_title')),
        qrBox,
        field(t('nav_url_label'), h('input', {
          id: 'nav-url', type: 'url', value: url, inputmode: 'url',
          onchange: async (ev) => {
            S.settings.navUrl = ev.target.value.trim();
            await saveSettings();
            qrBox.innerHTML = qrSvg(encodeQR(S.settings.navUrl || defaultAppUrl()), { label: t('nav_qr_alt') });
          },
        }), t('nav_qr_help'), 'nav-url')),
      h('section', { class: 'card' },
        h('h2', {}, t('nav_blank_title')),
        h('p', { class: 'muted' }, t('nav_blank_help')),
        h('div', { class: 'field' }, h('span', { class: 'label' }, t('p_lang')),
          h('div', { class: 'segmented', role: 'radiogroup', 'aria-label': t('p_lang') }, ['en', 'es', 'both'].map((lg) => h('label', { class: `seg${blankLang === lg ? ' on' : ''}` },
            h('input', { type: 'radio', name: 'b-lang', value: lg, checked: blankLang === lg, class: 'visually-hidden', onchange: (ev) => { blankLang = lg; ev.target.closest('.segmented').querySelectorAll('.seg').forEach((l) => l.classList.toggle('on', l.contains(ev.target))); } }),
            lg === 'en' ? 'English' : lg === 'es' ? 'Español' : t('p_lang_both'))))),
        field(t('nav_blank_months'), h('input', { id: 'b-pages', type: 'number', min: '1', max: '12', value: '1', onchange: (ev) => { blankPages = Math.min(12, Math.max(1, parseInt(ev.target.value, 10) || 1)); } }), null, 'b-pages'),
        field(t('nav_org_label'), h('input', { id: 'b-org', type: 'text', maxlength: '100', value: S.settings.navOrg || '', onchange: async (ev) => { S.settings.navOrg = ev.target.value; await saveSettings(); } }), null, 'b-org'),
        h('button', {
          type: 'button', class: 'btn btn-primary',
          onclick: () => {
            const u = S.settings.navUrl || defaultAppUrl();
            const res = buildBlankLog({ lang: blankLang, pages: blankPages, url: u, org: S.settings.navOrg, qr: encodeQR(u), thresholds: eff().thresholds });
            const href = download(res.bytes, `hours-wallet-blank-log-${blankLang}.pdf`, 'application/pdf');
            status.replaceChildren(h('a', { class: 'btn btn-small btn-ghost', href, target: '_blank', rel: 'noopener' }, t('p_open')));
          },
        }, t('nav_make_blank')),
        status)),
    h('section', { class: 'card' },
      h('h2', {}, t('nav_tips_title')),
      h('ol', { class: 'tips' }, [1, 2, 3, 4, 5].map((n) => h('li', {}, t(`nav_tip_${n}`))))));
}

// ---------------------------------------------------------------- demo + self-test
async function loadDemo() {
  const { entries, settings } = makeDemoData(today());
  for (const en of entries) {
    if (en.demoPhoto && typeof document !== 'undefined') {
      try {
        const img = await makeDemoImage(en.demoPhoto, en);
        const att = { id: `att_${en.id}`, entryId: en.id, blob: img.blob, width: img.width, height: img.height, createdAt: new Date().toISOString() };
        await S.store.put('attachments', att);
        en.attachmentIds = [att.id];
      } catch { /* canvas unavailable */ }
    }
    delete en.demoPhoto;
    await S.store.put('entries', en);
  }
  S.settings = { ...freshSettings(), ...settings, lang: S.settings.lang, demoMadeOn: today() };
  await saveSettings();
  await loadData();
}

async function decodeQrInBrowser(qr) {
  if (!('BarcodeDetector' in window)) return null;
  try {
    const formats = await window.BarcodeDetector.getSupportedFormats();
    if (!formats.includes('qr_code')) return null;
    const scale = 8;
    const n = qr.size + 8;
    const c = document.createElement('canvas');
    c.width = c.height = n * scale;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = '#000';
    qr.modules.forEach((row, r) => row.forEach((dark, col) => { if (dark) g.fillRect((col + 4) * scale, (r + 4) * scale, scale, scale); }));
    const found = await new window.BarcodeDetector({ formats: ['qr_code'] }).detect(c);
    return found.length ? found[0].rawValue : '';
  } catch {
    return null;
  }
}

async function selfTest() {
  const results = [];
  const check = (name, ok, detail = '') => results.push({ name, ok: Boolean(ok), detail });
  try {
    for (const s of ['entries', 'attachments', 'settings']) await S.store.clear(s);
    await loadData();
    check('storage opens', S.store.kind === 'indexeddb' || S.store.kind === 'memory', S.store.kind);
    check('rules loaded', S.rules.federal && S.rules.list.length >= 7, `${S.rules.list.length} states`);
    await loadDemo();
    check('demo data saved and reloaded', S.entries.length >= 10, `${S.entries.length} entries`);
    check('demo photos saved', S.attachments.size >= 4, `${S.attachments.size} photos`);
    for (const tab of TABS) {
      S.tab = tab;
      render();
      check(`renders ${tab}`, $('#main').textContent.trim().length > 50);
    }
    S.tab = 'months';
    render();
    check('months show meters', document.querySelectorAll('.month .meter').length >= 6);
    check('review window shown', document.querySelector('.window .chip'));
    check('cure timer shown', document.querySelector('.cure'));
    const e = eff();
    const caregiver = screen({ age: '30', child13: 'yes' }, e);
    check('screener: parent of a 10-year-old is likely exempt', caregiver.status === 'likely_exempt' && caregiver.letters.includes('caregiver_attestation'));
    const packet = await packetBytes({ months: availableMonths(), lang: 'both', letters: LETTER_ORDER, photos: true });
    const head = String.fromCharCode(...packet.bytes.slice(0, 5));
    check('packet PDF built (EN + ES, photos, all letters)', head === '%PDF-' && packet.bytes.length > 20000 && packet.photos >= 4, `${packet.pages} pages, ${packet.bytes.length} bytes, ${packet.photos} photos`);
    window.__packetPdf = bytesToBase64(packet.bytes);
    const blank = buildBlankLog({ lang: 'es', pages: 2, url: APP_URL, org: 'Clinic', qr: encodeQR(APP_URL) });
    check('blank log PDF built', blank.pages === 2);
    window.__blankPdf = bytesToBase64(blank.bytes);
    const qr = encodeQR(APP_URL);
    const decoded = await decodeQrInBrowser(qr);
    check('QR code decodes', decoded === null || decoded === APP_URL, decoded === null ? 'BarcodeDetector not available, skipped' : decoded);
    const bk = await makeBackup({ entries: S.entries, attachments: [...S.attachments.values()], settings: S.settings });
    const back = readBackup(JSON.parse(JSON.stringify(bk)));
    check('backup round-trips', back.entries.length === S.entries.length && back.attachments.length === S.attachments.size);
    S.settings.lang = 'es';
    S.tab = 'screener';
    render();
    check('Spanish UI', $('nav').textContent.includes('Exenciones'));
    S.settings.lang = 'en';
    S.tab = 'months';
    render();
  } catch (err) {
    check('no exceptions', false, String((err && err.stack) || err));
  }
  const ok = results.every((r) => r.ok);
  const pre = h('pre', { id: 'selftest-report' }, results.map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.name}${r.detail ? ` (${r.detail})` : ''}`).join('\n'));
  document.body.append(pre);
  document.body.dataset.selftest = ok ? 'pass' : 'fail';
}

// ---------------------------------------------------------------- boot
function onHash() {
  const id = location.hash.slice(1);
  if (TABS.includes(id) && id !== S.tab) {
    S.tab = id;
    S.editing = null;
    render();
  }
}

async function init() {
  const dbName = S.selftest ? 'hours-wallet-selftest' : S.demo ? 'hours-wallet-demo' : 'hours-wallet';
  S.store = await openStore(dbName);
  try {
    await loadRules();
  } catch (err) {
    $('#app').replaceChildren(h('div', { class: 'card error' }, h('h1', {}, 'Hours Wallet'), h('p', {}, `Could not load the rules files (${err.message}). Serve this folder over http, for example: node scripts/serve.mjs`)));
    if (S.selftest) document.body.dataset.selftest = 'fail';
    return;
  }
  await loadData();
  if (!S.settings.lang) S.settings.lang = (navigator.language || '').toLowerCase().startsWith('es') ? 'es' : 'en';
  // The demo's dates are relative to today, so rebuild it (in its own database)
  // when it was made on another day; otherwise countdowns would be stale.
  if (S.demo && !S.selftest && (!S.entries.length || S.settings.demoMadeOn !== today())) {
    for (const s of ['entries', 'attachments']) await S.store.clear(s);
    await loadDemo();
  }
  const id = location.hash.slice(1);
  if (TABS.includes(id)) S.tab = id;
  render();
  window.addEventListener('hashchange', onHash);
  if (S.selftest) await selfTest();
  else if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
}

init();
