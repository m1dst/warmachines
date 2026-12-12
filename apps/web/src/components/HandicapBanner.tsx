import { useState } from 'react';
import type { FogHandicap } from '@war-machines/shared';
import { Link } from '../lib/router.js';

interface Props {
  principal: { callsign: string; fogHandicap?: FogHandicap | null; fogHandicapSince?: string | null } | null;
}

const KEY = (callsign: string) => `wm.handicapBanner.${callsign.toUpperCase()}`;
/** The handicap the banner was dismissed for: its strength and when it was set. */
const stamp = (h: FogHandicap, since: string | null | undefined) => `${h}@${since ?? ''}`;

function dismissed(callsign: string, value: string): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY(callsign)) === value;
  } catch {
    return false; // No storage: keep showing it rather than hide it for good.
  }
}

/**
 * Tells a signed-in player that the organisers have given them a fog handicap (spec 018), at the
 * top of every page. Dismissed per browser and player; shown again when the handicap changes
 * (another strength, or set again later).
 */
export function HandicapBanner({ principal }: Props) {
  const h = principal?.fogHandicap ?? null;
  const value = h ? stamp(h, principal?.fogHandicapSince) : '';
  const [hiddenFor, setHiddenFor] = useState<string | null>(null);
  if (!principal || !h) return null;
  if (hiddenFor === value || dismissed(principal.callsign, value)) return null;
  const dismiss = () => {
    try {
      globalThis.localStorage?.setItem(KEY(principal.callsign), value);
    } catch {
      // Storage blocked: hidden for this page view only.
    }
    setHiddenFor(value);
  };
  return (
    <section className="banner banner--handicap" aria-label="Your fog handicap">
      <svg viewBox="0 0 20 12" aria-hidden="true" className="handicap-badge__sym">
        <path d="M1 3.5h12M5 6h14M1 8.5h12" />
      </svg>
      <p>
        {h === 'thick' ? (
          <>
            You are playing under a thick fog handicap, set by the organisers. Your board, score and rank are hidden from you and from everyone else until each
            month&apos;s results are final.
          </>
        ) : (
          <>
            You are playing under a fog handicap, set by the organisers. The map and the deployable squares are hidden from you only; your hits, score and rank
            show as usual.
          </>
        )}{' '}
        It never changes your score. <Link to="/options#player-handicaps">How handicaps work</Link>
      </p>
      <button type="button" className="linkbtn" onClick={dismiss} aria-label="Dismiss the fog handicap notice">
        Dismiss
      </button>
    </section>
  );
}
