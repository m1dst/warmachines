import type { FogHandicap } from '@war-machines/shared';
import { InfoTip } from './InfoTip.js';

const NAME: Record<FogHandicap, string> = { fog: 'Fog handicap', thick: 'Thick fog handicap' };
const HIDES: Record<FogHandicap, string> = {
  fog: 'the map and the deployable squares are hidden from them until the results are final',
  thick: 'the map, the deployable squares and all their results are hidden until the results are final, from them and from everyone else',
};

/**
 * A player's fog handicap, shown openly by their callsign (spec 018, FR-1809): a fog symbol and the
 * strength in words, never colour alone, with a tip saying what it hides.
 */
export function HandicapBadge({ handicap }: { handicap: FogHandicap }) {
  return (
    <span className={`handicap-badge handicap-badge--${handicap} infotip-host`}>
      <svg viewBox="0 0 20 12" aria-hidden="true" className="handicap-badge__sym">
        <path d="M1 3.5h12M5 6h14M1 8.5h12" />
      </svg>
      {NAME[handicap]}
      <InfoTip label={NAME[handicap]}>
        This player plays under a {handicap === 'thick' ? 'thick fog' : 'fog'} handicap set by the organisers: {HIDES[handicap]}. It never changes a score.
      </InfoTip>
    </span>
  );
}
