/** One-page PDF writer (spec 016, research R8). */
import { describe, expect, it } from 'vitest';
import { buildPdf, pdfString, type PdfText } from './pdf.js';

/** A tiny stand-in JPEG body: the writer copies the bytes and never decodes them. */
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 1, 2, 3, 0x28, 0x29, 0x5c, 0xff, 0xd9]);

const latin1 = (b: Uint8Array) => Array.from(b, (c) => String.fromCharCode(c)).join('');

function make(texts: PdfText[] = [{ x: 1485, y: 700, size: 170, text: 'G4ABC', anchor: 'middle', width: 600 }]) {
  return buildPdf({
    jpeg: JPEG,
    widthPx: 3508,
    heightPx: 2480,
    page: { w: 2970, h: 2100 },
    texts,
    info: {
      title: 'Certificate of Service: G4ABC, November 2026',
      author: 'Example ARC (Radio)',
      subject: 'War Machines battle certificate',
      created: '2026-12-10T12:34:56Z',
    },
  });
}

describe('buildPdf', () => {
  it('is a PDF 1.4 file with a valid cross-reference table', () => {
    const bytes = make();
    const s = latin1(bytes);
    expect(s.startsWith('%PDF-1.4\n')).toBe(true);
    expect(s.trimEnd().endsWith('%%EOF')).toBe(true);
    const startxref = Number(/startxref\n(\d+)\n%%EOF/.exec(s)![1]);
    expect(s.slice(startxref, startxref + 4)).toBe('xref');
    const xref = /xref\n0 (\d+)\n([\s\S]*?)trailer/.exec(s)!;
    const count = Number(xref[1]);
    const entries = xref[2]!.trim().split('\n').slice(1);
    expect(entries).toHaveLength(count - 1);
    entries.forEach((e, i) => {
      const offset = Number(e.slice(0, 10));
      expect(s.slice(offset).startsWith(`${i + 1} 0 obj`), `object ${i + 1}`).toBe(true);
    });
    expect(s).toMatch(new RegExp(`trailer\\n<< /Size ${count} /Root 1 0 R /Info \\d+ 0 R >>`));
  });

  it('has one A4 landscape page with the JPEG as a DCT image', () => {
    const s = latin1(make());
    expect(s.match(/\/Type \/Page\b/g)).toHaveLength(1);
    expect(s).toContain('/MediaBox [0 0 841.89 595.28]');
    expect(s).toMatch(/\/Subtype \/Image \/Width 3508 \/Height 2480 \/ColorSpace \/DeviceRGB \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length 14/);
    // The image bytes are copied verbatim between stream and endstream.
    expect(s).toContain(`stream\n${latin1(JPEG)}\nendstream`);
    expect(s).toContain('q 841.89 0 0 595.28 0 0 cm /Im1 Do Q');
  });

  it('writes each text invisibly (render mode 3) in Helvetica at its place on the page', () => {
    const s = latin1(make());
    expect(s).toContain('/BaseFont /Helvetica /Encoding /WinAnsiEncoding');
    expect(s).toContain('3 Tr');
    expect(s).toContain('(G4ABC) Tj');
    // 170 units = 48.19 pt; centred text starts half its width left of x; y measured from the bottom.
    expect(s).toMatch(/\/F1 48\.19 Tf/);
    expect(s).toMatch(/1 0 0 1 335\.9\d 396\.8\d Tm/);
  });

  it('escapes parentheses and backslashes, and replaces characters WinAnsi lacks', () => {
    expect(pdfString('a(b)c\\d')).toBe('(a\\(b\\)c\\\\d)');
    expect(pdfString('Joint 2nd · 5°')).toBe('(Joint 2nd \\267 5\\260)');
    expect(pdfString('Radio – club')).toBe('(Radio \\226 club)');
    expect(pdfString('数')).toBe('(?)');
  });

  it('writes rotated text with a rotation matrix', () => {
    const s = latin1(make([{ x: 100, y: 100, size: 64, text: 'VICTORY', anchor: 'middle', width: 300, rotate: -9 }]));
    expect(s).toMatch(/0\.988 0\.156 -0\.156 0\.988 [\d.-]+ [\d.-]+ Tm \(VICTORY\) Tj/);
  });

  it('has an Info dictionary with title, author, subject, creator and creation date', () => {
    const s = latin1(make());
    expect(s).toContain('/Title (Certificate of Service: G4ABC, November 2026)');
    expect(s).toContain('/Author (Example ARC \\(Radio\\))');
    expect(s).toContain('/Subject (War Machines battle certificate)');
    expect(s).toContain('/Creator (War Machines)');
    expect(s).toContain('/CreationDate (D:20261210123456Z)');
  });
});
