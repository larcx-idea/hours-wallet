import { readFileSync } from 'node:fs';

const root = new URL('../../', import.meta.url);
export const readJSON = (p) => JSON.parse(readFileSync(new URL(p, root), 'utf8'));
export const readText = (p) => readFileSync(new URL(p, root), 'utf8');
export const federal = () => readJSON('rules/federal.json');
export const state = (id) => readJSON(`rules/states/${id}.json`);
export const rulesIndex = () => readJSON('rules/index.json');

// 4x3 baseline RGB JPEG and 5x2 progressive grayscale JPEG.
export const JPEG_RGB = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAADAAQDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDiqKKK8A/Wz//Z', 'base64'));
export const JPEG_GRAY_PROGRESSIVE = Uint8Array.from(Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/wgALCAACAAUBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oACAEBAAAAEH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q==', 'base64'));

const WIN_BACK = { 0x91: '‘', 0x92: '’', 0x93: '“', 0x94: '”', 0x95: '•', 0x96: '–', 0x97: '—', 0x80: '€', 0x85: '…' };

/** Readable text of every Tj string in a PDF we wrote, joined with spaces (undoes wrapping). */
export function pdfTextContent(bytes) {
  const raw = Buffer.from(bytes).toString('latin1');
  const out = [];
  for (const m of raw.matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)) {
    const s = m[1].replace(/\\([0-7]{3}|.)/g, (_, e) => (e.length === 3 ? String.fromCharCode(parseInt(e, 8)) : e));
    out.push([...s].map((c) => WIN_BACK[c.charCodeAt(0)] || c).join(''));
  }
  return out.join(' ');
}

/** Parse a PDF's xref table and check that every offset points at "N 0 obj". */
export function checkXref(bytes) {
  const text = Buffer.from(bytes).toString('latin1');
  const sx = text.lastIndexOf('startxref');
  const xrefAt = parseInt(text.slice(sx + 9).trim().split(/\s+/)[0], 10);
  if (text.slice(xrefAt, xrefAt + 4) !== 'xref') throw new Error('startxref does not point at xref');
  const lines = text.slice(xrefAt).split('\n');
  const [, count] = lines[1].split(' ').map(Number);
  for (let i = 1; i < count; i++) {
    const off = parseInt(lines[2 + i].slice(0, 10), 10);
    const head = text.slice(off, off + 20);
    if (!head.startsWith(`${i} 0 obj`)) throw new Error(`xref entry ${i} points at "${head.slice(0, 12)}"`);
  }
  return { objects: count - 1, text };
}
