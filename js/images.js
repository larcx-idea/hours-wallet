// Browser-only image helpers: shrink photos to JPEG before storing them, and
// draw clearly-labelled sample "proof" images for the demo.

function canvasToJpeg(canvas, quality = 0.82) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not encode image'))), 'image/jpeg', quality);
  });
}

async function decode(file) {
  if (typeof createImageBitmap === 'function') {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return { src: bmp, width: bmp.width, height: bmp.height };
    } catch {
      /* fall through */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { src: img, width: img.naturalWidth, height: img.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Resize so the long side is at most `max` px and re-encode as JPEG. */
export async function compressImage(file, { max = 1600, quality = 0.82 } = {}) {
  const { src, width, height } = await decode(file);
  const scale = Math.min(1, max / Math.max(width, height));
  const w = Math.max(1, Math.round(width * scale));
  const h = Math.max(1, Math.round(height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(src, 0, 0, w, h);
  if (src.close) src.close();
  return { blob: await canvasToJpeg(canvas, quality), width: w, height: h };
}

/** A sample proof image, stamped SAMPLE. kind: stub | gig | signin */
export async function makeDemoImage(kind, entry) {
  const w = 900;
  const h = 640;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  g.fillStyle = '#fdfdfb';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#1b2a33';
  g.font = 'bold 34px sans-serif';
  const title = kind === 'gig' ? 'Weekly earnings summary' : kind === 'signin' ? 'Volunteer sign-in sheet' : 'Earnings statement';
  g.fillText(title, 40, 70);
  g.font = '22px sans-serif';
  g.fillStyle = '#4a5a64';
  g.fillText(`${entry.source}  ·  ${entry.date}`, 40, 110);
  g.strokeStyle = '#c9d2d8';
  g.lineWidth = 2;
  const rows = kind === 'gig'
    ? [['Deliveries', '58'], ['Online time', `${entry.hours} h`], ['Earnings', `$${entry.pay.toFixed(2)}`], ['Mileage (expense)', `$${entry.expenses.toFixed(2)}`]]
    : kind === 'signin'
      ? [['Name', 'Sam Rivera'], ['Shift', 'Sat 9:00-13:00'], ['Hours', `${entry.hours}`], ['Supervisor', entry.supervisor || '']]
      : [['Hours worked', `${entry.hours}`], ['Rate', '$12.50'], ['Gross pay', `$${entry.pay.toFixed(2)}`], ['Pay date', entry.date]];
  rows.forEach(([k, v], i) => {
    const y = 170 + i * 80;
    g.beginPath();
    g.moveTo(40, y + 30);
    g.lineTo(w - 40, y + 30);
    g.stroke();
    g.fillStyle = '#1b2a33';
    g.font = '26px sans-serif';
    g.fillText(k, 40, y);
    g.font = 'bold 26px sans-serif';
    g.textAlign = 'right';
    g.fillText(v, w - 40, y);
    g.textAlign = 'left';
  });
  g.save();
  g.translate(w / 2, h / 2);
  g.rotate(-0.35);
  g.font = 'bold 130px sans-serif';
  g.fillStyle = 'rgba(200, 60, 40, 0.18)';
  g.textAlign = 'center';
  g.fillText('SAMPLE', 0, 40);
  g.restore();
  return { blob: await canvasToJpeg(c, 0.8), width: w, height: h };
}
