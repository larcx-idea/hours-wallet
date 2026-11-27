// A small, dependency-free PDF writer: text (Helvetica, WinAnsi so Spanish
// accents work), lines, boxes, JPEG images and QR codes. Coordinates are in
// points with the origin at the TOP-left of the page (y grows downward);
// the writer flips them to PDF's bottom-left origin.

// Helvetica and Helvetica-Bold advance widths for ASCII 32..126 (from the
// standard Adobe font metrics), in 1/1000 em.
const HELV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
const HELV_B = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];

// Unicode -> WinAnsi bytes for the 0x80-0x9F range. Latin-1 (0xA0-0xFF) maps 1:1.
const WIN = { 0x20ac: 0x80, 0x201a: 0x82, 0x0192: 0x83, 0x201e: 0x84, 0x2026: 0x85, 0x2020: 0x86, 0x2021: 0x87, 0x02c6: 0x88, 0x2030: 0x89, 0x0160: 0x8a, 0x2039: 0x8b, 0x0152: 0x8c, 0x017d: 0x8e, 0x2018: 0x91, 0x2019: 0x92, 0x201c: 0x93, 0x201d: 0x94, 0x2022: 0x95, 0x2013: 0x96, 0x2014: 0x97, 0x02dc: 0x98, 0x2122: 0x99, 0x0161: 0x9a, 0x203a: 0x9b, 0x0153: 0x9c, 0x017e: 0x9e, 0x0178: 0x9f };
const SPECIAL_W = { 0x80: 556, 0x85: 1000, 0x91: 222, 0x92: 222, 0x93: 333, 0x94: 333, 0x95: 350, 0x96: 556, 0x97: 1000, 0xa1: 333, 0xbf: 611, 0xa9: 737, 0xb0: 400, 0xd7: 584, 0xa0: 278 };

/** Map a JS string to WinAnsi byte values. Unsupported characters become '?'. */
export function toWinAnsi(str) {
  const out = [];
  for (const ch of String(str)) {
    const cp = ch.codePointAt(0);
    if (cp === 9) out.push(32);
    else if (cp >= 32 && cp < 127) out.push(cp);
    else if (cp >= 0xa0 && cp <= 0xff) out.push(cp);
    else if (WIN[cp]) out.push(WIN[cp]);
    else if (cp === 0x2010 || cp === 0x2011 || cp === 0x2212) out.push(45);
    else if (cp >= 0x300 && cp <= 0x36f) continue; // stray combining mark
    else out.push(63);
  }
  return out;
}

function byteWidth(b, bold) {
  if (b >= 32 && b < 127) return (bold ? HELV_B : HELV)[b - 32];
  if (SPECIAL_W[b]) return SPECIAL_W[b];
  if (b >= 0xc0) {
    const base = String.fromCharCode(b).normalize('NFD').charCodeAt(0);
    if (base >= 32 && base < 127) return (bold ? HELV_B : HELV)[base - 32];
  }
  return 556;
}

/** Escape WinAnsi bytes into a PDF literal string body (ASCII only). */
function pdfString(bytes) {
  let s = '';
  for (const b of bytes) {
    if (b === 40 || b === 41 || b === 92) s += '\\' + String.fromCharCode(b);
    else if (b < 32 || b > 126) s += '\\' + b.toString(8).padStart(3, '0');
    else s += String.fromCharCode(b);
  }
  return s;
}

const num = (n) => {
  const r = Math.round(n * 100) / 100;
  return Object.is(r, -0) ? '0' : String(r);
};
const rgb = (c) => c.map((v) => num(v)).join(' ');

/** Read width, height and color components from a baseline or progressive JPEG. */
export function jpegInfo(b) {
  if (!(b && b[0] === 0xff && b[1] === 0xd8)) throw new Error('Not a JPEG');
  let i = 2;
  while (i + 3 < b.length) {
    if (b[i] !== 0xff) { i++; continue; }
    const m = b[i + 1];
    if (m === 0xff) { i++; continue; }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8], components: b[i + 9] };
    }
    i += 2 + len;
  }
  throw new Error('JPEG has no size header');
}

const enc = (s) => {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
};

export class Pdf {
  constructor({ width = 612, height = 792, title = 'Document' } = {}) {
    this.W = width;
    this.H = height;
    this.title = title;
    this.pages = [];
    this.images = [];
    this.page = null;
  }

  addPage(meta = {}) {
    this.page = { ops: [], meta };
    this.pages.push(this.page);
    return this.page;
  }

  usePage(p) { this.page = p; }

  widthOf(str, size = 11, bold = false) {
    let w = 0;
    for (const b of toWinAnsi(str)) w += byteWidth(b, bold);
    return (w * size) / 1000;
  }

  text(str, x, y, { size = 11, bold = false, color = [0, 0, 0], align = 'left' } = {}) {
    const bytes = toWinAnsi(str);
    if (!bytes.length) return;
    const w = this.widthOf(str, size, bold);
    const xx = align === 'right' ? x - w : align === 'center' ? x - w / 2 : x;
    this.page.ops.push(`BT /${bold ? 'F2' : 'F1'} ${num(size)} Tf ${rgb(color)} rg ${num(xx)} ${num(this.H - y)} Td (${pdfString(bytes)}) Tj ET`);
  }

  /** Split text into lines that fit maxWidth. Honors \n. Breaks very long words. */
  wrap(str, maxWidth, size = 11, bold = false) {
    const lines = [];
    for (const para of String(str ?? '').split('\n')) {
      const words = para.split(/\s+/).filter(Boolean);
      if (!words.length) { lines.push(''); continue; }
      let line = '';
      for (let word of words) {
        while (this.widthOf(word, size, bold) > maxWidth && word.length > 1) {
          let cut = word.length - 1;
          while (cut > 1 && this.widthOf(word.slice(0, cut), size, bold) > maxWidth) cut--;
          if (line) { lines.push(line); line = ''; }
          lines.push(word.slice(0, cut));
          word = word.slice(cut);
        }
        const trial = line ? `${line} ${word}` : word;
        if (this.widthOf(trial, size, bold) <= maxWidth) line = trial;
        else { lines.push(line); line = word; }
      }
      lines.push(line);
    }
    return lines;
  }

  /** Draw wrapped text; returns the y below the last line. */
  paragraph(str, x, y, maxWidth, opts = {}) {
    const size = opts.size || 11;
    const lh = opts.lineHeight || size * 1.35;
    const lines = this.wrap(str, maxWidth, size, opts.bold);
    lines.forEach((ln, i) => this.text(ln, x, y + size + i * lh, opts));
    return y + lines.length * lh + (lh - size) / 2;
  }

  rect(x, y, w, h, { fill = null, stroke = null, lineWidth = 0.75 } = {}) {
    const op = fill && stroke ? 'B' : fill ? 'f' : 'S';
    const parts = ['q'];
    if (fill) parts.push(`${rgb(fill)} rg`);
    if (stroke) parts.push(`${rgb(stroke)} RG ${num(lineWidth)} w`);
    parts.push(`${num(x)} ${num(this.H - y - h)} ${num(w)} ${num(h)} re ${op} Q`);
    this.page.ops.push(parts.join(' '));
  }

  line(x1, y1, x2, y2, { color = [0, 0, 0], lineWidth = 0.75, dash = null } = {}) {
    const d = dash ? `[${dash.join(' ')}] 0 d ` : '';
    this.page.ops.push(`q ${rgb(color)} RG ${num(lineWidth)} w ${d}${num(x1)} ${num(this.H - y1)} m ${num(x2)} ${num(this.H - y2)} l S Q`);
  }

  /** img: { bytes: Uint8Array (JPEG) }. Width/height are read from the JPEG. */
  image(img, x, y, w, h) {
    let entry = this.images.find((e) => e.bytes === img.bytes);
    if (!entry) {
      const info = jpegInfo(img.bytes);
      entry = { bytes: img.bytes, ...info, name: `Im${this.images.length + 1}` };
      this.images.push(entry);
    }
    this.page.ops.push(`q ${num(w)} 0 0 ${num(h)} ${num(x)} ${num(this.H - y - h)} cm /${entry.name} Do Q`);
    return entry;
  }

  /** Draw a QR matrix (array of boolean rows) as vector squares. */
  qr(modules, x, y, size, { color = [0, 0, 0] } = {}) {
    const n = modules.length;
    const s = size / n;
    const parts = [`q ${rgb(color)} rg`];
    for (let r = 0; r < n; r++) {
      let c = 0;
      while (c < n) {
        if (!modules[r][c]) { c++; continue; }
        let end = c;
        while (end < n && modules[r][end]) end++;
        parts.push(`${num(x + c * s)} ${num(this.H - y - (r + 1) * s)} ${num((end - c) * s)} ${num(s)} re`);
        c = end;
      }
    }
    parts.push('f Q');
    this.page.ops.push(parts.join(' '));
  }

  /** Serialize to bytes. */
  output() {
    if (!this.pages.length) this.addPage();
    const objs = [null, null];
    const add = (parts) => { objs.push(parts); return objs.length; };
    const f1 = add(['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>']);
    const f2 = add(['<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>']);
    const imgRefs = this.images.map((im) => {
      const cs = im.components === 1 ? '/DeviceGray' : im.components === 4 ? '/DeviceCMYK /Decode [1 0 1 0 1 0 1 0]' : '/DeviceRGB';
      const n = add([`<< /Type /XObject /Subtype /Image /Width ${im.width} /Height ${im.height} /ColorSpace ${cs} /BitsPerComponent 8 /Filter /DCTDecode /Length ${im.bytes.length} >>\nstream\n`, im.bytes, '\nendstream']);
      return `/${im.name} ${n} 0 R`;
    });
    const xobj = imgRefs.length ? ` /XObject << ${imgRefs.join(' ')} >>` : '';
    const kids = [];
    for (const p of this.pages) {
      const content = p.ops.join('\n');
      const c = add([`<< /Length ${content.length} >>\nstream\n${content}\nendstream`]);
      kids.push(add([`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${this.W} ${this.H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >>${xobj} >> /Contents ${c} 0 R >>`]));
    }
    objs[0] = ['<< /Type /Catalog /Pages 2 0 R >>'];
    objs[1] = [`<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(' ')}] /Count ${kids.length} >>`];
    const info = add([`<< /Title (${pdfString(toWinAnsi(this.title))}) /Producer (Hours Wallet) /Creator (Hours Wallet) >>`]);

    const chunks = [];
    let offset = 0;
    const push = (part) => {
      const b = typeof part === 'string' ? enc(part) : part;
      chunks.push(b);
      offset += b.length;
    };
    push('%PDF-1.4\n%âãÏÓ\n');
    const offsets = [];
    objs.forEach((parts, i) => {
      offsets.push(offset);
      push(`${i + 1} 0 obj\n`);
      parts.forEach(push);
      push('\nendobj\n');
    });
    const xref = offset;
    push(`xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`);
    push(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(offset);
    let p = 0;
    for (const c of chunks) { out.set(c, p); p += c.length; }
    return out;
  }
}
