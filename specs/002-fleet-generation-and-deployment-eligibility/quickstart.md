# Quickstart: Fleet Generation and Deployment Eligibility

## Prerequisites

Node 22, `npm ci`. Feature 001 foundational modules (`region.ts`, `mask.ts`, `sha256.ts`, `canonical-json.ts`) present.

## Engine tests

```bash
npm test -w packages/game-engine -- --run test/prng test/fleet     # placement, commitment, lifecycle, public view
npm run test:integration -- engine-parity fleet-secrecy            # Workers runtime parity + secrecy suite
```

## Regenerate / check the default mask

```bash
# one-off: download Natural Earth 1:10m land GeoJSON to .wm/cache/ (gitignored), then
npm run geo:build -- --source .wm/cache/ne_10m_land.geojson \
  --region config/regions/central-europe-v1.json --out config/geo/central-europe-v1.land.geojson

npm run mask:generate -- --region config/regions/central-europe-v1.json \
  --land config/geo/central-europe-v1.land.geojson \
  --overrides config/masks/central-europe-v1.overrides.json \
  --activity tests/fixtures/activity/synthetic-activity.csv \
  --out config/masks/central-europe-v1.json --version 1 --generated-at 2026-11-27T00:00:00Z --check
```

Expected: exit 0 ("no drift"). Open `config/masks/central-europe-v1.review.svg` and `.review.md` to
review each square. For real evidence use `--activity data/private/<export>.csv` locally — never
commit that file; the report contains only counts.

## Try placement

```bash
npx tsx -e "import {generateFleet,fleetCommitment,DEFAULT_RULES} from './packages/game-engine/src/index.ts';
import region from './config/regions/central-europe-v1.json' with {type:'json'};
import mask from './config/masks/central-europe-v1.json' with {type:'json'};
const rules={...DEFAULT_RULES,region,mask}; const seed='00112233445566778899aabbccddeeff';
const f=generateFleet(rules,seed); console.log(f, fleetCommitment(seed,f));"
```

Running it twice prints the same layout and commitment.
