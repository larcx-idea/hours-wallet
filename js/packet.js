// Builds the proof packet PDF and the blank printable log. Pure: takes data,
// returns bytes. Images are passed in as JPEG bytes (the app shrinks photos
// to JPEG when they are added).

import { Pdf, jpegInfo } from './pdf.js';
import { t } from './i18n.js';
import { monthLabel, dateLabel } from './dates.js';
import { summarizeMonth, groupForLetters, seasonalAverage } from './ledger.js';
import { LETTERS, LETTER_ORDER } from './templates.js';
import { rateMonthNote } from './rules-engine.js';

const W = 612;
const H = 792;
const M = 54;
const CW = W - 2 * M;
const BOTTOM = H - 64;

const INK = [0.1, 0.12, 0.15];
const MUTED = [0.4, 0.43, 0.48];
const ACCENT = [0.04, 0.38, 0.4];
const TINT = [0.92, 0.96, 0.96];
const LINE = [0.78, 0.81, 0.84];
const GOOD = [0.09, 0.45, 0.25];
const WARN = [0.66, 0.33, 0.0];
const INFO = [0.15, 0.33, 0.6];

export const money = (n) => `$${(Math.round(n * 100) / 100).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
export const hrs = (n) => String(Math.round(n * 100) / 100);
/** "$580" for whole dollars, "$12.50" otherwise. */
export const moneyShort = (n) => (Number.isInteger(n) ? `$${n.toLocaleString('en-US')}` : money(n));

/** A cursor that flows content down the page and adds pages as needed. */
class Flow {
  constructor(pdf, lang) {
    this.pdf = pdf;
    this.lang = lang;
    this.y = M;
  }
  page() {
    this.pdf.addPage({ lang: this.lang });
    this.y = M;
  }
  ensure(h) {
    if (this.y + h > BOTTOM) {
      this.page();
      return true;
    }
    return false;
  }
  gap(n) { this.y += n; }
  para(str, opts = {}) {
    const size = opts.size || 10.5;
    const x = opts.x ?? M;
    const width = opts.width ?? CW;
    const lines = this.pdf.wrap(str, width, size, opts.bold);
    const lh = size * 1.35;
    for (const ln of lines) {
      this.ensure(lh);
      this.pdf.text(ln, x, this.y + size, { size, bold: opts.bold, color: opts.color || INK });
      this.y += lh;
    }
  }
}

function statusText(s, lang) {
  if (s.metBy.includes('exempt')) return t('met_exempt', {}, lang);
  if (s.metBy.includes('hours')) return t('met_hours', {}, lang);
  if (s.metBy.includes('income')) return t('met_income', {}, lang);
  if (s.metBy.includes('school')) return t('met_school', {}, lang);
  if (s.metBy.includes('seasonal')) return t('met_seasonal', {}, lang);
  if (s.exemptUnconfirmed) return t('met_exempt_check', {}, lang);
  return t('not_met', {}, lang);
}

/** Generic table with wrapping cells, repeating the header on new pages. */
function table(flow, cols, rows, { size = 9, headFill = TINT, zebra = true, minRow = 0 } = {}) {
  const pdf = flow.pdf;
  const pad = 4;
  const widths = cols.map((c) => c.w * CW);
  const drawHead = () => {
    const heads = cols.map((c, i) => pdf.wrap(c.label, widths[i] - pad * 2, size, true));
    const lh = size * 1.25;
    const hh = Math.max(...heads.map((l) => l.length)) * lh + pad * 2;
    pdf.rect(M, flow.y, CW, hh, { fill: headFill });
    let x = M;
    cols.forEach((c, i) => {
      const align = c.align === 'right' ? 'right' : 'left';
      const tx = align === 'right' ? x + widths[i] - pad : x + pad;
      heads[i].forEach((ln, li) => pdf.text(ln, tx, flow.y + pad + size + li * lh, { size, bold: true, color: INK, align }));
      x += widths[i];
    });
    flow.y += hh;
  };
  flow.ensure(size * 4);
  drawHead();
  rows.forEach((row, ri) => {
    const cellLines = row.map((cell, i) => pdf.wrap(String(cell ?? ''), widths[i] - pad * 2, size));
    const lh = size * 1.3;
    const rh = Math.max(minRow, Math.max(...cellLines.map((l) => l.length)) * lh + pad * 2);
    if (flow.ensure(rh)) drawHead();
    if (zebra && ri % 2 === 1) pdf.rect(M, flow.y, CW, rh, { fill: [0.975, 0.98, 0.98] });
    let x = M;
    cellLines.forEach((lines, i) => {
      const align = cols[i].align === 'right' ? 'right' : 'left';
      lines.forEach((ln, li) => {
        const tx = align === 'right' ? x + widths[i] - pad : x + pad;
        pdf.text(ln, tx, flow.y + pad + size + li * lh, { size, color: INK, align });
      });
      x += widths[i];
    });
    flow.y += rh;
    pdf.line(M, flow.y, M + CW, flow.y, { color: LINE, lineWidth: 0.5 });
  });
}

function box(flow, title, body, { fill = TINT, color = ACCENT, size = 9.5 } = {}) {
  const pdf = flow.pdf;
  const pad = 10;
  const lines = pdf.wrap(body, CW - pad * 2, size);
  const lh = size * 1.35;
  const h = pad * 2 + (title ? 14 : 0) + lines.length * lh;
  flow.ensure(h);
  pdf.rect(M, flow.y, CW, h, { fill });
  pdf.rect(M, flow.y, 3, h, { fill: color });
  let y = flow.y + pad;
  if (title) {
    pdf.text(title, M + pad, y + 10, { size: 10.5, bold: true, color });
    y += 14;
  }
  lines.forEach((ln, i) => pdf.text(ln, M + pad, y + size + i * lh, { size, color: INK }));
  flow.y += h + 10;
}

function typeLabel(type, lang) {
  return t(`tshort_${type}`, {}, lang);
}

function coverPage(flow, o, lang, summaries) {
  const pdf = flow.pdf;
  flow.page();
  pdf.text('HOURS WALLET', M, flow.y + 9, { size: 9, bold: true, color: ACCENT });
  flow.gap(18);
  flow.para(t('pdf_title', {}, lang), { size: 21, bold: true });
  flow.gap(2);
  flow.para(t('pdf_subtitle', {}, lang), { size: 11.5, color: MUTED });
  flow.gap(12);

  const eff = o.eff;
  const stateName = eff.state ? `${eff.state.name[lang]} · ${eff.state.program[lang]}` : t('state_federal', {}, lang);
  const monthsText = o.months.length ? `${monthLabel(o.months[0], lang)} - ${monthLabel(o.months[o.months.length - 1], lang)}` : '-';
  const info = [
    [t('pdf_name', {}, lang), o.name || '______________________________'],
    [t('pdf_state', {}, lang), stateName],
    [t('pdf_months', {}, lang), monthsText],
    [t('pdf_prepared', {}, lang), t('pdf_prepared_with', { date: dateLabel(o.today, lang, 'long') }, lang)],
  ];
  for (const [k, v] of info) {
    const lines = pdf.wrap(v, CW - 110, 10.5);
    flow.ensure(lines.length * 14 + 4);
    pdf.text(k, M, flow.y + 10.5, { size: 10.5, bold: true, color: MUTED });
    lines.forEach((ln, i) => pdf.text(ln, M + 110, flow.y + 10.5 + i * 14, { size: 10.5, color: INK }));
    flow.y += lines.length * 14 + 4;
  }
  flow.gap(12);

  if (!summaries.length) {
    // Letters-only packet (for example an exempt parent with nothing to log).
    box(flow, t('pdf_letters_only_title', {}, lang), t('pdf_letters_only_body', {}, lang), { fill: [0.93, 0.95, 0.99], color: INFO });
  } else {
    pdf.text(t('pdf_summary', {}, lang), M, flow.y + 12, { size: 12.5, bold: true, color: INK });
    flow.gap(20);
    table(flow, [
      { label: t('pdf_col_month', {}, lang), w: 0.24 },
      { label: t('pdf_col_hours', {}, lang), w: 0.12, align: 'right' },
      { label: t('pdf_col_income', {}, lang), w: 0.16, align: 'right' },
      { label: t('pdf_col_result', {}, lang), w: 0.32 },
      { label: t('pdf_col_proof', {}, lang), w: 0.16, align: 'right' },
    ], summaries.map((s) => [
      monthLabel(s.month, lang),
      hrs(s.hours.total),
      money(s.income.total),
      statusText(s, lang),
      `${s.withProof}/${s.entryCount}`,
    ]), { size: 9.5 });
    flow.gap(14);
  }

  box(flow, t('pdf_rule_title', {}, lang), t('pdf_rule_body', { hours: eff.thresholds.hours_per_month, income: moneyShort(eff.thresholds.income_per_month) }, lang));

  const sr = o.screenResult;
  if (sr && (sr.exempt.length || sr.hardship.length || sr.paths.length || sr.maybe.length || sr.notSubject.length)) {
    const items = [...sr.notSubject, ...sr.exempt, ...sr.hardship, ...sr.paths, ...sr.maybe]
      .map((r) => `- ${r.title[lang]} (${r.cite})`).join('\n');
    box(flow, t('pdf_screen_title', {}, lang), items, { fill: [0.93, 0.95, 0.99], color: INFO });
  }
  box(flow, null, t('pdf_disclaimer', {}, lang), { fill: [1, 0.96, 0.9], color: WARN, size: 9 });
}

function monthPage(flow, o, lang, s, photoNo) {
  const pdf = flow.pdf;
  flow.page();
  pdf.text(monthLabel(s.month, lang), M, flow.y + 18, { size: 18, bold: true, color: INK });
  const status = statusText(s, lang);
  const sw = pdf.widthOf(status, 9.5, true) + 16;
  const col = s.met ? GOOD : WARN;
  pdf.rect(M + CW - sw, flow.y + 2, sw, 18, { fill: col });
  pdf.text(status, M + CW - sw / 2, flow.y + 14.5, { size: 9.5, bold: true, color: [1, 1, 1], align: 'center' });
  flow.gap(30);
  const th = o.eff.thresholds;
  flow.para(t('pdf_month_stats', {
    hours: hrs(s.hours.total), needH: th.hours_per_month, income: money(s.income.total), needI: moneyShort(th.income_per_month),
  }, lang), { size: 10.5, color: MUTED });
  if (s.income.gigGross > 0) flow.para(t('pdf_gig_note', { gross: money(s.income.gigGross), exp: money(s.income.gigExpenses), net: money(s.income.gigNet) }, lang), { size: 9.5, color: MUTED });
  if (s.seasonal) flow.para(t('seasonal_avg', { money: money(s.seasonal.average) }, lang), { size: 9.5, color: MUTED });
  if (s.exempt) {
    const r = o.eff.rules.find((x) => x.id === s.exempt.reason);
    const reason = [r ? r.title[lang] : t('exempt_other', {}, lang), s.exempt.text].filter(Boolean).join(': ');
    const counted = s.exempt.status === 'counts';
    flow.para(t(counted ? 'pdf_exempt_note' : 'pdf_exempt_note_check', { reason }, lang), { size: 10, bold: true, color: counted ? INFO : WARN });
  }
  flow.gap(8);

  const list = o.entries.filter((e) => e.date.startsWith(s.month)).sort((a, b) => a.date.localeCompare(b.date));
  if (!list.length) {
    flow.para(t('pdf_no_entries', {}, lang), { size: 10, color: MUTED });
    return;
  }
  const rows = list.map((e) => {
    let where = e.source;
    if (e.type === 'volunteer' && (e.supervisor || e.contact)) where += `\n${t('pdf_supervisor', { name: [e.supervisor, e.contact].filter(Boolean).join(', ') }, lang)}`;
    if (e.type === 'school' && e.halfTime) where += `\n${t('entry_halftime', {}, lang)}`;
    let pay = '';
    if (e.type === 'job' && e.pay) pay = money(e.pay);
    if (e.type === 'gig' && e.pay) pay = e.expenses ? `${money(e.pay)}\n- ${money(e.expenses)}` : money(e.pay);
    const photos = (e.attachmentIds || []).map((id) => photoNo.get(id)).filter(Boolean).map((n) => `#${n}`).join(' ');
    return [dateLabel(e.date, lang, 'medium'), typeLabel(e.type, lang), where, e.hours ? hrs(e.hours) : '', pay, photos, e.notes || ''];
  });
  table(flow, [
    { label: t('pdf_col_date', {}, lang), w: 0.14 },
    { label: t('pdf_col_type', {}, lang), w: 0.12 },
    { label: t('pdf_col_where', {}, lang), w: 0.26 },
    { label: t('pdf_col_hours', {}, lang), w: 0.08, align: 'right' },
    { label: t('pdf_col_pay', {}, lang), w: 0.12, align: 'right' },
    { label: t('pdf_col_photo', {}, lang), w: 0.09 },
    { label: t('pdf_col_notes', {}, lang), w: 0.19 },
  ], rows);
}

function photoPages(flow, o, lang, ordered) {
  if (!ordered.length) return;
  const pdf = flow.pdf;
  flow.page();
  pdf.text(t('pdf_photos_title', {}, lang), M, flow.y + 16, { size: 16, bold: true, color: INK });
  flow.gap(28);
  const boxH = 290;
  for (const p of ordered) {
    const img = o.images.get(p.id);
    if (!img) continue;
    if (flow.y + boxH + 24 > BOTTOM) flow.page();
    const caption = t('pdf_photo_caption', { n: p.n, date: dateLabel(p.entry.date, lang), type: typeLabel(p.entry.type, lang), source: p.entry.source }, lang);
    pdf.text(caption, M, flow.y + 10, { size: 9.5, bold: true, color: INK });
    flow.gap(16);
    const size = img.width && img.height ? img : jpegInfo(img.bytes);
    let iw = size.width;
    let ih = size.height;
    const scale = Math.min(CW / iw, boxH / ih);
    iw *= scale;
    ih *= scale;
    pdf.rect(M, flow.y, CW, ih + 2, { stroke: LINE, lineWidth: 0.5 });
    pdf.image(img, M + (CW - iw) / 2, flow.y + 1, iw, ih);
    flow.gap(ih + 18);
  }
}

function letterPage(flow, lang, id, prefill) {
  const pdf = flow.pdf;
  const L = LETTERS[lang][id];
  flow.page();
  pdf.text('HOURS WALLET', M, flow.y + 9, { size: 8.5, bold: true, color: ACCENT });
  flow.gap(16);
  flow.para(L.title, { size: 15, bold: true });
  flow.gap(8);
  for (const b of L.blocks) {
    if (b.t === 'note') {
      box(flow, null, b.text, { size: 9 });
    } else if (b.t === 'p') {
      flow.para(b.text, { size: 10.5 });
      flow.gap(6);
    } else if (b.t === 'fields') {
      for (const f of b.items) {
        flow.ensure(30);
        const v = f.key && prefill[f.key] ? String(prefill[f.key]) : '';
        if (v) pdf.text(v, M + 2, flow.y + 13, { size: 11, color: INK });
        pdf.line(M, flow.y + 17, M + CW, flow.y + 17, { color: MUTED, lineWidth: 0.6 });
        pdf.text(f.label, M, flow.y + 26, { size: 8, color: MUTED });
        flow.gap(32);
      }
    } else if (b.t === 'checks') {
      for (const item of b.items) {
        const lines = pdf.wrap(item, CW - 22, 10);
        flow.ensure(lines.length * 13 + 5);
        pdf.rect(M, flow.y + 1.5, 10, 10, { stroke: INK, lineWidth: 0.8 });
        lines.forEach((ln, i) => pdf.text(ln, M + 18, flow.y + 10 + i * 13, { size: 10, color: INK }));
        flow.gap(lines.length * 13 + 5);
      }
      flow.gap(4);
    } else if (b.t === 'table') {
      const rows = (prefill[b.rowsKey] || []).slice();
      while (rows.length < b.minRows) rows.push(b.cols.map(() => ' '));
      table(flow, b.cols.map((label, i) => ({ label, w: b.widths[i] })), rows, { size: 9.5, zebra: false, minRow: 22 });
      flow.gap(10);
    } else if (b.t === 'sign') {
      flow.ensure(44);
      const sw = CW * 0.62;
      pdf.line(M, flow.y + 26, M + sw, flow.y + 26, { color: INK, lineWidth: 0.7 });
      pdf.line(M + sw + 20, flow.y + 26, M + CW, flow.y + 26, { color: INK, lineWidth: 0.7 });
      pdf.text(b.items[0], M, flow.y + 36, { size: 8, color: MUTED });
      pdf.text(b.items[1] || '', M + sw + 20, flow.y + 36, { size: 8, color: MUTED });
      flow.gap(48);
    }
  }
}

function letterPrefills(o, lang, id) {
  const months = o.months;
  const base = {
    name: o.name || '',
    months: months.length ? months.map((m) => monthLabel(m, lang, 'short')).join(', ') : '',
    today: dateLabel(o.today, lang),
  };
  const bySource = (type, toRow) => {
    const rows = groupForLetters(o.entries, type, months);
    const sources = [...new Set(rows.map((r) => r.source))];
    if (!sources.length) return [base];
    return sources.map((src) => {
      const mine = rows.filter((r) => r.source === src);
      return { ...base, source: src, supervisor: mine.find((r) => r.supervisor)?.supervisor || '', contact: mine.find((r) => r.contact)?.contact || '', rows: mine.map(toRow) };
    });
  };
  if (id === 'volunteer_supervisor') return bySource('volunteer', (r) => [r.source, monthLabel(r.month, lang), hrs(r.hours), '']).map((p) => ({ ...p, volunteerRows: p.rows }));
  if (id === 'employer_hours') return bySource('job', (r) => [r.source, monthLabel(r.month, lang), r.hours ? hrs(r.hours) : '', r.pay ? money(r.pay) : '']).map((p) => ({ ...p, jobRows: p.rows }));
  if (id === 'school_enrollment') return bySource('school', (r) => [r.source, monthLabel(r.month, lang)]);
  if (id === 'gig_self_attestation') {
    const rows = groupForLetters(o.entries, 'gig', months).map((r) => [r.source, monthLabel(r.month, lang), r.hours ? hrs(r.hours) : '', money(r.pay), r.expenses ? money(r.expenses) : '']);
    return [{ ...base, gigRows: rows }];
  }
  return [base];
}

function addFooters(pdf) {
  const total = pdf.pages.length;
  pdf.pages.forEach((p, i) => {
    pdf.usePage(p);
    const lang = p.meta.lang || 'en';
    pdf.line(M, H - 44, W - M, H - 44, { color: LINE, lineWidth: 0.5 });
    pdf.text(t('pdf_footer', {}, lang), M, H - 30, { size: 8, color: MUTED });
    pdf.text(t('pdf_page', { n: i + 1, total }, lang), W - M, H - 30, { size: 8, color: MUTED, align: 'right' });
  });
}

/**
 * o = { lang: 'en'|'es'|'both', eff, entries, notes, months (asc), letters, images: Map(id -> {bytes,width,height}),
 *       screenResult, name, today, seasonal }
 */
export function buildPacket(o) {
  const langs = o.lang === 'both' ? ['en', 'es'] : [o.lang === 'es' ? 'es' : 'en'];
  const pdf = new Pdf({ title: t('pdf_title', {}, langs[0]) });
  const months = [...o.months].sort();
  const opts = { ...o, months, images: o.images || new Map(), notes: o.notes || {} };
  const summaries = months.map((m) => {
    const s = summarizeMonth(o.entries, m, o.eff.thresholds, rateMonthNote(opts.notes[m], o.eff));
    if (o.seasonal) {
      s.seasonal = seasonalAverage(o.entries, m, o.eff.thresholds);
      if (s.seasonal.met && !s.met) { s.metBy.push('seasonal'); s.met = true; }
    }
    return s;
  });
  // Number photos in the order they appear in the month tables.
  const photoNo = new Map();
  const ordered = [];
  for (const m of months) {
    const list = o.entries.filter((e) => e.date.startsWith(m)).sort((a, b) => a.date.localeCompare(b.date));
    for (const e of list) {
      for (const id of e.attachmentIds || []) {
        if (!opts.images.has(id) || photoNo.has(id)) continue;
        photoNo.set(id, ordered.length + 1);
        ordered.push({ id, n: ordered.length + 1, entry: e });
      }
    }
  }
  const letters = LETTER_ORDER.filter((id) => (o.letters || []).includes(id));
  langs.forEach((lang, li) => {
    const flow = new Flow(pdf, lang);
    coverPage(flow, opts, lang, summaries);
    for (const s of summaries) monthPage(flow, opts, lang, s, photoNo);
    if (li === 0) photoPages(flow, opts, lang, ordered);
    for (const id of letters) for (const pre of letterPrefills(opts, lang, id)) letterPage(flow, lang, id, pre);
  });
  addFooters(pdf);
  return { bytes: pdf.output(), pages: pdf.pages.length, photos: ordered.length };
}

/** Blank printable log for navigators: one page per month, with a QR code to the app. */
export function buildBlankLog({ lang = 'en', pages = 1, url = '', org = '', qr = null, thresholds = { hours_per_month: 80, income_per_month: 580 } }) {
  const langs = lang === 'both' ? ['en', 'es'] : [lang === 'es' ? 'es' : 'en'];
  const pdf = new Pdf({ title: t('pdf_blank_title', {}, langs[0]) });
  for (const lg of langs) {
    for (let p = 0; p < pages; p++) {
      const flow = new Flow(pdf, lg);
      flow.page();
      const qrSize = 78;
      const textW = CW - (qr ? qrSize + 16 : 0);
      pdf.text('HOURS WALLET', M, flow.y + 9, { size: 8.5, bold: true, color: ACCENT });
      flow.gap(16);
      flow.para(t('pdf_blank_title', {}, lg), { size: 18, bold: true, width: textW });
      flow.para(t('pdf_blank_sub', { hours: thresholds.hours_per_month, income: moneyShort(thresholds.income_per_month) }, lg), { size: 10.5, color: MUTED, width: textW });
      if (qr) {
        pdf.qr(qr.modules, M + CW - qrSize, M, qrSize);
        const cap = pdf.wrap(t('pdf_blank_scan', {}, lg), qrSize + 30, 7.5);
        cap.forEach((ln, i) => pdf.text(ln, M + CW - qrSize / 2, M + qrSize + 10 + i * 9, { size: 7.5, color: MUTED, align: 'center' }));
      }
      flow.gap(10);
      pdf.text(t('pdf_blank_name', {}, lg), M, flow.y + 11, { size: 10.5, color: INK });
      pdf.text(t('pdf_blank_month', {}, lg), M + 270, flow.y + 11, { size: 10.5, color: INK });
      flow.y = Math.max(flow.y + 26, qr ? M + qrSize + 34 : 0);
      const cols = [
        { label: t('pdf_col_date', {}, lg), w: 0.1 },
        { label: t('pdf_blank_activity', {}, lg), w: 0.17 },
        { label: t('pdf_col_where', {}, lg), w: 0.22 },
        { label: t('pdf_col_hours', {}, lg), w: 0.09 },
        { label: t('pdf_col_pay', {}, lg), w: 0.1 },
        { label: t('pdf_blank_contact', {}, lg), w: 0.22 },
        { label: t('pdf_blank_proof', {}, lg), w: 0.1 },
      ];
      const rows = Array.from({ length: 15 }, () => cols.map(() => ' '));
      table(flow, cols, rows, { size: 8.5, zebra: true, minRow: 23 });
      flow.gap(12);
      pdf.text(t('pdf_blank_totals', {}, lg), M, flow.y + 11, { size: 10.5, bold: true, color: INK });
      flow.gap(22);
      const checks = [t('met_hours', {}, lg), t('met_income', {}, lg), t('met_school', {}, lg), t('met_exempt', {}, lg)];
      let x = M;
      for (const c of checks) {
        pdf.rect(x, flow.y, 10, 10, { stroke: INK, lineWidth: 0.8 });
        pdf.text(c, x + 15, flow.y + 9, { size: 9.5, color: INK });
        x += pdf.widthOf(c, 9.5) + 34;
      }
      flow.gap(22);
      flow.para(t('pdf_blank_tips', {}, lg), { size: 9, color: MUTED });
      if (org) flow.para(t('pdf_blank_org', { org }, lg), { size: 9.5, bold: true, color: INK });
      if (url) flow.para(url, { size: 8.5, color: ACCENT });
    }
  }
  addFooters(pdf);
  return { bytes: pdf.output(), pages: pdf.pages.length };
}
