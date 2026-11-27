/** Original War Machines artwork: logo mark and machine silhouettes (inline SVG, no assets). */
import type { SVGProps } from 'react';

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
