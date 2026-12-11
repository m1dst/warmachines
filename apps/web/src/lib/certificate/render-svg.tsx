/**
 * Draws a certificate layout as SVG (spec 016, research R6). Presentation attributes only: the
 * site's Content Security Policy (`style-src 'self'`) blocks `<style>` elements and `style`
 * attributes in the page. The export step adds a `<style>` with embedded fonts to its own copy.
 */
import { forwardRef, useId } from 'react';
import type { Face } from './metrics.js';
import { CERT } from './palette.js';
import { PAGE, emblem, type El, type Layout } from './layout.js';

export const FONT_FAMILY: Record<Face, string> = {
  display: "'Black Ops One', 'Arial Black', Impact, sans-serif",
  body: "'Saira Semi Condensed', 'Arial Narrow', Arial, sans-serif",
  bold: "'Saira Semi Condensed', 'Arial Narrow', Arial, sans-serif",
};

/** Camouflage blobs of the site's --camo tile (240 units), by colour. */
const CAMO: [string, string][] = [
  [
    CERT.camo[1],
    'M-20 20C10 0 40 10 70 4S120 20 110 44 70 60 60 84 10 100-10 80ZM120 70C150 50 190 60 220 48S260 70 250 96 210 110 200 136 150 150 130 128 100 96 120 70ZM30 140C60 120 90 140 100 170S80 210 50 220 0 230-10 200 0 156 30 140ZM150 180C180 170 210 190 240 186S270 220 250 240 200 260 170 250 130 210 150 180Z',
  ],
  [
    CERT.camo[2],
    'M60 40C80 30 100 50 96 70S70 90 50 80 40 50 60 40ZM170 110C200 100 230 120 226 146S190 170 172 156 150 120 170 110ZM80 180C100 168 128 180 130 200S110 230 88 222 64 196 80 180ZM200 10C220 0 250 10 246 30S220 46 204 40 186 20 200 10Z',
  ],
  [
    CERT.camo[3],
    'M110 100C126 92 140 108 134 120S112 130 104 120 98 106 110 100ZM10 110C24 100 44 110 40 126S20 140 8 132-2 118 10 110ZM190 210C204 202 222 212 218 226S200 238 190 232 180 216 190 210ZM140 20C150 12 168 18 166 30S150 42 142 36 132 26 140 20Z',
  ],
];
const SHIFTS = [-240, 0, 240].flatMap((x) => [-240, 0, 240].map((y) => [x, y] as const));

export interface CertificateSvgProps {
  layout: Layout;
  /** Same-origin or data: URL of the club logo; null draws the War Machines emblem. */
  logoHref: string | null;
  labelledBy?: string;
  describedBy?: string;
}

export const CertificateSvg = forwardRef<SVGSVGElement, CertificateSvgProps>(function CertificateSvg({ layout, logoHref, labelledBy, describedBy }, ref) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const camoId = `camo-${id}`;
  return (
    <svg
      ref={ref}
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${PAGE.w} ${PAGE.h}`}
      role="img"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      className="certificate__svg"
      textRendering="geometricPrecision"
    >
      <defs>
        <pattern id={camoId} patternUnits="userSpaceOnUse" width="240" height="240" patternTransform="scale(2.6)">
          <rect width="240" height="240" fill={CERT.camo[0]} />
          {CAMO.map(([fill, d]) => (
            <g key={fill} fill={fill}>
              {SHIFTS.map(([x, y]) => (
                <path key={`${x},${y}`} transform={`translate(${x} ${y})`} d={d} />
              ))}
            </g>
          ))}
        </pattern>
      </defs>
      {layout.elements.map((e, i) => element(e, i, camoId, logoHref))}
    </svg>
  );
});

function rotation(r?: { a: number; cx: number; cy: number }): string | undefined {
  return r ? `rotate(${r.a} ${r.cx} ${r.cy})` : undefined;
}

function element(e: El, key: number, camoId: string, logoHref: string | null) {
  switch (e.k) {
    case 'rect':
      return (
        <rect
          key={key}
          x={e.x}
          y={e.y}
          width={e.w}
          height={e.h}
          rx={e.rx}
          fill={e.fill ?? 'none'}
          stroke={e.stroke}
          strokeWidth={e.sw}
          strokeDasharray={e.dash}
          opacity={e.opacity}
          transform={rotation(e.rotate)}
        />
      );
    case 'path':
      return (
        <path
          key={key}
          d={e.d}
          fill={e.fill ?? 'none'}
          stroke={e.stroke}
          strokeWidth={e.sw}
          strokeDasharray={e.dash}
          strokeLinecap={e.stroke ? 'round' : undefined}
          strokeLinejoin={e.stroke ? 'round' : undefined}
          opacity={e.opacity}
          transform={rotation(e.rotate)}
        />
      );
    case 'circle':
      return <circle key={key} cx={e.cx} cy={e.cy} r={e.r} fill={e.fill ?? 'none'} stroke={e.stroke} strokeWidth={e.sw} />;
    case 'camo':
      return <rect key={key} x={e.x} y={e.y} width={e.w} height={e.h} fill={`url(#${camoId})`} />;
    case 'logo':
      if (logoHref) return <image key={key} x={e.x} y={e.y} width={e.w} height={e.h} href={logoHref} preserveAspectRatio="xMidYMid meet" />;
      {
        const els: El[] = [];
        emblem(els, e.x + e.w / 2, e.y + e.h / 2, e.w * 0.42);
        return <g key={key}>{els.map((x, i) => element(x, i, camoId, null))}</g>;
      }
    case 'qr': {
      const n = e.modules.length;
      const s = e.size / (n + 8); // four-module quiet zone on each side
      let d = '';
      e.modules.forEach((row, y) =>
        row.forEach((dark, x) => {
          if (dark) d += `M${(e.x + (x + 4) * s).toFixed(2)} ${(e.y + (y + 4) * s).toFixed(2)}h${s.toFixed(2)}v${s.toFixed(2)}h-${s.toFixed(2)}z`;
        }),
      );
      return <path key={key} d={d} fill="#000000" shapeRendering="crispEdges" />;
    }
    case 'text':
      return (
        <text
          key={key}
          x={e.x}
          y={e.y}
          fontFamily={FONT_FAMILY[e.face]}
          fontWeight={e.face === 'bold' ? 700 : 400}
          fontSize={e.size}
          fill={e.fill}
          textAnchor={e.anchor}
          letterSpacing={e.spacing}
          opacity={e.opacity}
          textLength={e.fit ? e.box : undefined}
          lengthAdjust={e.fit ? 'spacingAndGlyphs' : undefined}
          transform={e.rotate ? `rotate(${e.rotate} ${e.x} ${e.y})` : undefined}
        >
          {e.text}
        </text>
      );
  }
}
