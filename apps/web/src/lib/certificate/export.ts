/**
 * Certificate downloads (spec 016, research R6 to R8): the on-screen SVG is copied with its fonts
 * and logo embedded as data URLs, loaded as an image from a `data:` URL (the site's CSP allows
 * `img-src data:` but not `blob:`), drawn on a 3508 by 2480 canvas (A4 at 300 dpi), and saved as
 * PNG, or as JPEG inside a one-page PDF.
 */

export const EXPORT = { w: 3508, h: 2480, dpi: 300 } as const;

const FONT_FILES = [
  { family: 'Black Ops One', weight: 400, url: '/fonts/BlackOpsOne-Regular.ttf' },
  { family: 'Saira Semi Condensed', weight: 400, url: '/fonts/SairaSemiCondensed-Regular.ttf' },
  { family: 'Saira Semi Condensed', weight: 700, url: '/fonts/SairaSemiCondensed-Bold.ttf' },
] as const;

// ---------------------------------------------------------------------------
// PNG resolution (pure)
// ---------------------------------------------------------------------------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Sets the PNG's pixel density (pHYs, right after IHDR), replacing any existing pHYs chunk. */
export function setPngDpi(png: Uint8Array, dpi: number): Uint8Array {
  const sig = [137, 80, 78, 71, 13, 10, 26, 10];
  if (png.length < 33 || sig.some((b, i) => png[i] !== b)) return png;
  const v = new DataView(png.buffer, png.byteOffset, png.byteLength);
  const ppm = Math.round(dpi / 0.0254);
  const phys = new Uint8Array(21);
  const pv = new DataView(phys.buffer);
  pv.setUint32(0, 9);
  phys.set([0x70, 0x48, 0x59, 0x73], 4); // "pHYs"
  pv.setUint32(8, ppm);
  pv.setUint32(12, ppm);
  phys[16] = 1; // metres
  pv.setUint32(17, crc32(phys.subarray(4, 17)));

  const parts: Uint8Array[] = [png.subarray(0, 8)];
  let at = 8;
  while (at + 12 <= png.length) {
    const len = v.getUint32(at);
    const type = String.fromCharCode(png[at + 4]!, png[at + 5]!, png[at + 6]!, png[at + 7]!);
    const end = at + 12 + len;
    if (type !== 'pHYs') parts.push(png.subarray(at, end));
    if (type === 'IHDR') parts.push(phys);
    at = end;
  }
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Browser steps
// ---------------------------------------------------------------------------

async function dataUrl(url: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url}`);
  const blob = await res.blob();
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error ?? new Error('read failed'));
    r.readAsDataURL(blob);
  });
}

let fontCss: Promise<string> | null = null;
/** `@font-face` rules with the certificate fonts as data URLs (fetched once). */
function embeddedFonts(): Promise<string> {
  fontCss ??= Promise.all(
    FONT_FILES.map(async (f) => `@font-face{font-family:'${f.family}';font-weight:${f.weight};src:url(${await dataUrl(f.url)}) format('truetype');}`),
  ).then((rules) => rules.join(''));
  fontCss.catch(() => (fontCss = null));
  return fontCss;
}

/** A self-contained copy of the certificate SVG, as a `data:image/svg+xml` URL. */
export async function serialiseCertificate(svg: SVGSVGElement, logoUrl: string | null): Promise<string> {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  copy.setAttribute('width', String(EXPORT.w));
  copy.setAttribute('height', String(EXPORT.h));
  copy.removeAttribute('class');
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = await embeddedFonts();
  copy.insertBefore(style, copy.firstChild);
  const logo = logoUrl ? await dataUrl(logoUrl).catch(() => null) : null;
  for (const img of Array.from(copy.querySelectorAll('image'))) {
    if (logo) img.setAttribute('href', logo);
    else img.remove();
  }
  const xml = new XMLSerializer().serializeToString(copy);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml)}`;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

/** Draws the serialised certificate on a canvas of the export size. */
export async function renderCanvas(svgUrl: string): Promise<HTMLCanvasElement> {
  const img = new Image();
  img.decoding = 'sync';
  img.src = svgUrl;
  await img.decode();
  // Fonts inside an SVG image can apply a moment after decoding: wait two frames before drawing.
  await frame();
  await frame();
  const canvas = document.createElement('canvas');
  canvas.width = EXPORT.w;
  canvas.height = EXPORT.h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw images.');
  ctx.drawImage(img, 0, 0, EXPORT.w, EXPORT.h);
  return canvas;
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error(`This browser cannot make ${type}.`))), type, quality));
}

export async function pngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const bytes = new Uint8Array(await (await toBlob(canvas, 'image/png')).arrayBuffer());
  return new Blob([setPngDpi(bytes, EXPORT.dpi) as BlobPart], { type: 'image/png' });
}

export async function jpegBytes(canvas: HTMLCanvasElement, quality = 0.92): Promise<Uint8Array> {
  return new Uint8Array(await (await toBlob(canvas, 'image/jpeg', quality)).arrayBuffer());
}

/** Offers `blob` as a download named `fileName`. */
export function downloadBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
