/** Original War Machines artwork: logo mark and machine silhouettes (inline SVG, no assets). */
import { useId, type SVGProps } from 'react';

export function LogoMark({ size = 40, ...rest }: { size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true" focusable="false" {...rest}>
      <circle cx="32" cy="32" r="27" fill="var(--c-scope)" stroke="var(--c-accent)" strokeWidth="3" />
      <circle cx="32" cy="32" r="17" fill="none" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".55" />
      <circle cx="32" cy="32" r="7" fill="none" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".4" />
      <path d="M32 5v54M5 32h54" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".45" />
      <path className="logo-sweep" d="M32 32 L51 13 A27 27 0 0 1 59 32 Z" fill="var(--c-accent)" opacity=".35" />
      <circle cx="45" cy="21" r="4" fill="var(--c-amber)" />
      <path d="M14 46c4-3 8-3 12 0s8 3 12 0 8-3 12 0" fill="none" stroke="var(--c-amber)" strokeWidth="2" opacity=".8" />
    </svg>
  );
}

/**
 * The War Machines emblem for the front page: an original unit-patch design (octagonal patch,
 * radar scope over the 10x10 battle grid, tank silhouette, stencil lettering in the bundled
 * OFL-licensed Black Ops One). Inline SVG, theme colours only; the sweep stops for reduced motion.
 */
export function Emblem({ size = 220, className }: { size?: number; className?: string }) {
  const id = useId().replace(/:/g, '');
  const grid: string[] = [];
  for (let i = 1; i < 10; i++) grid.push(`M${100 + i * 20} 100V300M100 ${100 + i * 20}H300`);
  const octagon = (r: number) =>
    Array.from({ length: 8 }, (_, i) => {
      const a = ((i * 45 + 22.5) * Math.PI) / 180;
      return `${(200 + r * Math.cos(a)).toFixed(1)},${(200 + r * Math.sin(a)).toFixed(1)}`;
    }).join(' ');
  return (
    <svg viewBox="30 30 340 340" width={size} height={size} className={className} role="img" aria-labelledby={`${id}-t`}>
      <title id={`${id}-t`}>War Machines</title>
      <defs>
        <clipPath id={`${id}-scope`}>
          <circle cx="200" cy="200" r="87" />
        </clipPath>
        <path id={`${id}-top`} d="M92 200A108 108 0 0 1 308 200" />
        <path id={`${id}-bottom`} d="M77 200A123 123 0 0 0 323 200" />
      </defs>
      <polygon points={octagon(166)} fill="var(--c-bg2)" stroke="var(--c-accent)" strokeWidth="7" strokeLinejoin="round" />
      <polygon points={octagon(152)} fill="none" stroke="var(--c-accent)" strokeWidth="2" opacity=".55" strokeLinejoin="round" />
      <text fill="var(--c-text)" fontFamily="var(--font-display)" fontSize="29" letterSpacing="1">
        <textPath href={`#${id}-top`} startOffset="50%" textAnchor="middle">
          WAR MACHINES
        </textPath>
      </text>
      <text fill="var(--c-amber)" fontFamily="var(--font-display)" fontSize="16" letterSpacing="2.5">
        <textPath href={`#${id}-bottom`} startOffset="50%" textAnchor="middle">
          HUNT THE HIDDEN FLEET
        </textPath>
      </text>
      <path d="M76 200l6-4 6 4-6 4zM312 200l6-4 6 4-6 4z" fill="var(--c-amber)" />
      <circle cx="200" cy="200" r="90" fill="var(--c-scope)" stroke="var(--c-accent)" strokeWidth="5" />
      <g clipPath={`url(#${id}-scope)`}>
        <path d={grid.join('')} stroke="var(--c-accent)" strokeWidth="1" opacity=".22" />
        <path d="M200 98V302M98 200H302" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".5" />
        <circle cx="200" cy="200" r="58" fill="none" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".45" />
        <circle cx="200" cy="200" r="29" fill="none" stroke="var(--c-accent)" strokeWidth="1.5" opacity=".35" />
        <path className="emblem-sweep" d="M200 200L264 136A90 90 0 0 1 290 200Z" fill="var(--c-accent)" opacity=".3" />
        <circle cx="240" cy="158" r="5.5" fill="var(--c-amber)" />
        <circle cx="158" cy="172" r="3.5" fill="var(--c-amber)" opacity=".75" />
        <path d="M220 216l11 11M231 216l-11 11" stroke="var(--c-red)" strokeWidth="4" strokeLinecap="round" />
        <path d={SILHOUETTES.tank} transform="translate(158 224) scale(1.3)" fill="var(--c-accent)" />
      </g>
    </svg>
  );
}

const SILHOUETTES: Record<string, string> = {
  // Tank: hull, turret and barrel on tracks.
  tank: 'M6 40h52l-4 8H10zM12 30h30l6 10H8zM24 22h14l4 8H22zM38 24h20v3H38zM12 44a3 3 0 1 0 0.01 0M22 44a3 3 0 1 0 0.01 0M32 44a3 3 0 1 0 0.01 0M42 44a3 3 0 1 0 0.01 0M52 44a3 3 0 1 0 0.01 0',
  // Artillery battery: wheeled gun with long raised barrel.
  artillery: 'M10 42h30v4H10zM18 34h16l4 8H14zM28 33l26-16 2 3-26 16zM16 48a5 5 0 1 0 0.01 0M36 48a5 5 0 1 0 0.01 0M40 44l14 6-2 2-14-6z',
  // Fighter squadron: delta-wing jet seen from above.
  fighter: 'M32 6l4 14 18 14v4l-18-6-1 14 6 5v3l-9-3-9 3v-3l6-5-1-14-18 6v-4l18-14z',
  // Missile launcher: truck with an angled rocket.
  missile: 'M6 40h40v6H6zM46 34h10l4 6v6H46zM14 26l34-12 2 4-34 12zM46 14l8-3-4 7zM14 50a4 4 0 1 0 0.01 0M28 50a4 4 0 1 0 0.01 0M52 50a4 4 0 1 0 0.01 0',
  // Command vehicle: armoured truck with radio mast and antenna dish.
  command:
    'M6 34h36v12H6zM42 38h12l4 4v4H42zM12 26h20v8H12zM20 10v16h2V10zM16 12q5-6 10 0zM12 50a4 4 0 1 0 0.01 0M26 50a4 4 0 1 0 0.01 0M50 50a4 4 0 1 0 0.01 0',
};

export function MachineIcon({ type, size = 28, title }: { type: string; size?: number; title?: string }) {
  const d = SILHOUETTES[type] ?? SILHOUETTES.tank!;
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} role={title ? 'img' : undefined} aria-hidden={title ? undefined : true} focusable="false">
      {title ? <title>{title}</title> : null}
      <path d={d} fill="currentColor" />
    </svg>
  );
}
