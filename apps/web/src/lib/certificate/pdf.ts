/**
 * One-page PDF writer for certificates (spec 016, research R8). The page is the certificate as a
 * JPEG image, with every text written again over it invisibly (render mode 3) in Helvetica, so the
 * callsign, battle and certificate number can be selected, searched and copied. Hand-written: the
 * project takes no runtime dependency beyond React (ADR-0009). PDF 1.4, A4 landscape.
 */
import type { Anchor } from './layout.js';

export const A4 = { w: 841.89, h: 595.28 } as const;

export interface PdfText {
  /** Layout units (the page is `page.w` by `page.h`), baseline y measured from the top. */
  x: number;
  y: number;
  size: number;
  text: string;
  anchor: Anchor;
  /** Width the text occupies on the certificate, in layout units. */
  width: number;
  /** Degrees, as in SVG (clockwise with y down). */
  rotate?: number;
}

export interface PdfInput {
  jpeg: Uint8Array;
  widthPx: number;
  heightPx: number;
  page: { w: number; h: number };
  texts: PdfText[];
  info: { title: string; author: string; subject: string; created: string };
}

/** WinAnsiEncoding code points above Latin-1 that certificates may use. */
const WIN_ANSI: Record<number, number> = {
  0x2013: 0x96,
  0x2014: 0x97,
  0x2018: 0x91,
  0x2019: 0x92,
  0x201c: 0x93,
  0x201d: 0x94,
  0x2022: 0x95,
  0x20ac: 0x80,
  0x2026: 0x85,
};

/** A PDF literal string in WinAnsi: `( ) \` escaped, bytes above 126 as octal, anything else as "?". */
export function pdfString(s: string): string {
  let out = '(';
  for (const ch of s) {
    const cp = ch.codePointAt(0)!;
    const code = cp >= 0x20 && cp <= 0x7e ? cp : cp >= 0xa0 && cp <= 0xff ? cp : (WIN_ANSI[cp] ?? 0x3f);
    if (code === 0x28 || code === 0x29 || code === 0x5c) out += `\\${String.fromCharCode(code)}`;
    else if (code > 0x7e) out += `\\${code.toString(8).padStart(3, '0')}`;
    else out += String.fromCharCode(code);
  }
  return `${out})`;
}

const n2 = (v: number) => (Math.round(v * 100) / 100).toFixed(2);
const n3 = (v: number) => (Math.round(v * 1000) / 1000).toFixed(3);

function pdfDate(iso: string): string {
  return `D:${iso.replace(/[-:T]/g, '').slice(0, 14)}Z`;
}

/** Approximate Helvetica width of `s` in ems, to stretch the invisible text over the drawn text. */
function helveticaEms(s: string): number {
  let w = 0;
  for (const ch of s) w += /[A-Z0-9]/.test(ch) ? 0.64 : /[a-z]/.test(ch) ? 0.52 : ch === ' ' ? 0.28 : 0.4;
  return w;
}

export function buildPdf(input: PdfInput): Uint8Array {
  const k = A4.w / input.page.w;
  let content = `q ${A4.w} 0 0 ${A4.h} 0 0 cm /Im1 Do Q\nBT\n3 Tr\n`;
  for (const t of input.texts) {
    if (!t.text.trim()) continue;
    const size = t.size * k;
    const width = t.width * k;
    const start = t.anchor === 'start' ? 0 : t.anchor === 'end' ? -width : -width / 2;
    const ems = helveticaEms(t.text) * size;
    const tz = ems > 0 ? Math.max(20, Math.min(400, (100 * width) / ems)) : 100;
    const theta = (-(t.rotate ?? 0) * Math.PI) / 180;
    const [c, s] = [Math.cos(theta), Math.sin(theta)];
    const ox = t.x * k + start * c;
    const oy = A4.h - t.y * k + start * s;
    const matrix = t.rotate ? `${n3(c)} ${n3(s)} ${n3(-s)} ${n3(c)} ${n2(ox)} ${n2(oy)}` : `1 0 0 1 ${n2(ox)} ${n2(oy)}`;
    content += `/F1 ${n2(size)} Tf ${n2(tz)} Tz ${matrix} Tm ${pdfString(t.text)} Tj\n`;
  }
  content += 'ET\n';

  const enc = (s: string) => Uint8Array.from(s, (ch) => ch.charCodeAt(0) & 0xff);
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const push = (b: Uint8Array) => {
    parts.push(b);
    length += b.length;
  };
  const obj = (body: string | Uint8Array[]) => {
    offsets.push(length);
    push(enc(`${offsets.length} 0 obj\n`));
    if (typeof body === 'string') push(enc(body));
    else body.forEach(push);
    push(enc('\nendobj\n'));
  };

  push(enc('%PDF-1.4\n%\xe2\xe3\xcf\xd3\n'));
  obj('<< /Type /Catalog /Pages 2 0 R >>');
  obj('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${A4.w} ${A4.h}] /Resources << /XObject << /Im1 4 0 R >> /Font << /F1 5 0 R >> >> /Contents 6 0 R >>`);
  obj([
    enc(
      `<< /Type /XObject /Subtype /Image /Width ${input.widthPx} /Height ${input.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${input.jpeg.length} >>\nstream\n`,
    ),
    input.jpeg,
    enc('\nendstream'),
  ]);
  obj('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const contentBytes = enc(content);
  obj([enc(`<< /Length ${contentBytes.length} >>\nstream\n`), contentBytes, enc('\nendstream')]);
  const i = input.info;
  obj(
    `<< /Title ${pdfString(i.title)} /Author ${pdfString(i.author)} /Subject ${pdfString(i.subject)} /Creator (War Machines) /Producer (War Machines) /CreationDate (${pdfDate(i.created)}) >>`,
  );

  const xrefAt = length;
  const count = offsets.length + 1;
  let xref = `xref\n0 ${count}\n0000000000 65535 f \n`;
  for (const o of offsets) xref += `${String(o).padStart(10, '0')} 00000 n \n`;
  xref += `trailer\n<< /Size ${count} /Root 1 0 R /Info ${offsets.length} 0 R >>\nstartxref\n${xrefAt}\n%%EOF\n`;
  push(enc(xref));

  const out = new Uint8Array(length);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}
