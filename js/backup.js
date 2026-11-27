// Backup file: one JSON file with entries, settings and photos (base64).
// Works in browsers and in Node 22 (Blob, btoa, atob are global in both).

import { cleanEntry, validateEntry, negativeFields } from './ledger.js';
import { isISODate, isMonthKey } from './dates.js';

export const BACKUP_APP = 'hours-wallet';
export const BACKUP_VERSION = 1;

export function bytesToBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export function base64ToBytes(b64) {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export async function makeBackup({ entries, attachments, settings }, now = new Date()) {
  const atts = [];
  for (const a of attachments) {
    const bytes = new Uint8Array(await a.blob.arrayBuffer());
    const { blob, ...meta } = a;
    atts.push({ ...meta, type: blob.type || 'image/jpeg', data: bytesToBase64(bytes) });
  }
  return {
    app: BACKUP_APP,
    version: BACKUP_VERSION,
    exported_at: now.toISOString(),
    entries,
    settings,
    attachments: atts,
  };
}

/** Parse and check a backup object. Throws on anything that is not ours. */
export function readBackup(obj) {
  if (!obj || obj.app !== BACKUP_APP) throw new Error('Not a Hours Wallet backup');
  if (obj.version > BACKUP_VERSION) throw new Error('Backup is from a newer version');
  if (!Array.isArray(obj.entries) || !Array.isArray(obj.attachments)) throw new Error('Backup is incomplete');
  const attachments = obj.attachments.map((a, i) => {
    if (!a || typeof a !== 'object' || typeof a.id !== 'string' || !a.id || typeof a.data !== 'string') {
      throw new Error(`Backup photo ${i + 1} is damaged`);
    }
    const { data, type, ...meta } = a;
    return { ...meta, blob: new Blob([base64ToBytes(data)], { type: typeof type === 'string' && type ? type : 'image/jpeg' }) };
  });
  return { entries: obj.entries, settings: obj.settings || {}, attachments };
}

const isObj = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
const date = (v) => (isISODate(v) ? v : '');

/** Keep only the settings fields the app knows, with the right shapes. */
export function cleanSettings(raw) {
  const s = isObj(raw) ? raw : {};
  const answers = {};
  for (const [k, v] of Object.entries(isObj(s.answers) ? s.answers : {})) {
    if (typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v))) answers[k.slice(0, 40)] = String(v).slice(0, 20);
  }
  const monthNotes = {};
  for (const [k, v] of Object.entries(isObj(s.monthNotes) ? s.monthNotes : {})) {
    if (isMonthKey(k) && isObj(v) && typeof v.reason === 'string' && v.reason) monthNotes[k] = { reason: v.reason.slice(0, 60), text: str(v.text, 140) };
  }
  let packet = null;
  if (isObj(s.packet)) {
    const lang = ['en', 'es', 'both'].includes(s.packet.lang) ? s.packet.lang : 'en';
    packet = 'months' in s.packet
      ? {
        months: Array.isArray(s.packet.months) ? s.packet.months.filter(isMonthKey) : [],
        lang,
        letters: Array.isArray(s.packet.letters) ? s.packet.letters.filter((x) => typeof x === 'string') : [],
        photos: s.packet.photos !== false,
      }
      // A preset with only a language (the demo's { lang: 'both' }): the app fills in the rest.
      : { lang };
  }
  return {
    lang: ['en', 'es'].includes(s.lang) ? s.lang : '',
    state: typeof s.state === 'string' && /^(US|[A-Z]{2})$/.test(s.state) ? s.state : 'US',
    mode: s.mode === 'application' ? 'application' : 'renewal',
    renewalDate: date(s.renewalDate),
    lastRenewalDate: date(s.lastRenewalDate),
    applicationDate: date(s.applicationDate),
    noticeDate: date(s.noticeDate),
    name: str(s.name, 80),
    answers,
    monthNotes,
    navUrl: str(s.navUrl, 500),
    navOrg: str(s.navOrg, 100),
    packet,
  };
}

/**
 * Turn a parsed backup file into data that is safe to write, or throw.
 * Everything is checked BEFORE the app clears anything, so a damaged file can
 * never wipe the current log. Throws an Error whose message names the problem.
 */
export function prepareRestore(obj) {
  const data = readBackup(obj);
  const entries = data.entries.map((raw, i) => {
    let en;
    try {
      en = cleanEntry(raw);
    } catch {
      throw new Error(`Backup entry ${i + 1} is damaged`);
    }
    const { errors } = validateEntry(en);
    // The app never writes a negative number, so one in a backup means the file was damaged or edited.
    if (negativeFields(raw).length) errors.unshift('negative');
    if (errors.length) throw new Error(`Backup entry ${i + 1} is not valid (${errors.join(', ')})`);
    return en;
  });
  return { entries, attachments: data.attachments, settings: cleanSettings(data.settings) };
}
