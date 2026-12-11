/** npm run traceability: the checks on docs/TRACEABILITY.md. */
import { describe, expect, it } from 'vitest';
import { main, parseTraceability, specIds, traceabilityProblems, unmappedSpecs, type Repo } from '../traceability.js';

const SPEC = '- **FR-0901**: One.\n- **FR-0902**: Two.\n- **SC-0901**: Measured.\n';

const doc = (rows: string, links = 'Spec: [specs/009-x/spec.md](../specs/009-x/spec.md). Decision: [ADR-0001](decisions/0001-a.md).') =>
  `# Traceability\n\nIntro.\n\n## 009 Example\n\n${links}\n\n| Requirement | Summary | Tests |\n|---|---|---|\n${rows}`;

function repo(files: Record<string, string>): Repo {
  return { exists: (p) => p in files, read: (p) => files[p]! };
}

const FILES = {
  'specs/009-x/spec.md': SPEC,
  'docs/decisions/0001-a.md': '',
  'apps/worker/test/a.test.ts': '',
  'tests/e2e/b.spec.ts': '',
};

describe('traceability', () => {
  it('reads sections, links, rows and the files each row names', () => {
    const [s] = parseTraceability(doc('| FR-0901 | One | `apps/worker/test/a.test.ts` (case); `npm test`; [guide](../tests/e2e/b.spec.ts) |\n'));
    expect(s).toMatchObject({ number: '009', title: 'Example', links: ['specs/009-x/spec.md', 'docs/decisions/0001-a.md'] });
    expect(s!.rows).toEqual([{ id: 'FR-0901', line: 11, files: ['apps/worker/test/a.test.ts', 'tests/e2e/b.spec.ts'], manual: false }]);
    expect(specIds(SPEC)).toEqual(['FR-0901', 'FR-0902', 'SC-0901']);
    expect(specIds('- **FR-001–FR-003**: Range.\n- **FR-003a**: One.\n- **FR-007-FR-008**: Hyphen.')).toEqual([
      'FR-001',
      'FR-002',
      'FR-003',
      'FR-003a',
      'FR-007',
      'FR-008',
    ]);
  });

  it('passes a complete table; success criteria are optional', () => {
    const rows = '| FR-0901 | One | `apps/worker/test/a.test.ts` |\n| FR-0902 | Two | checked by hand |\n';
    expect(traceabilityProblems(doc(rows), repo(FILES))).toEqual([]);
  });

  it('finds every kind of broken link', () => {
    const rows = [
      '| FR-0901 | One | `apps/worker/test/gone.test.ts` |',
      '| FR-0901 | Again | `apps/worker/test/a.test.ts` |',
      '| FR-0999 | Unknown | `apps/worker/test/a.test.ts` |',
      '| SC-0901 | Measured | the whole suite |',
    ].join('\n');
    const without = repo(Object.fromEntries(Object.entries(FILES).filter(([k]) => k !== 'docs/decisions/0001-a.md')));
    expect(traceabilityProblems(doc(rows), without)).toEqual([
      '009 Example: linked file docs/decisions/0001-a.md does not exist',
      'docs/TRACEABILITY.md:11: FR-0901 names apps/worker/test/gone.test.ts, which does not exist',
      'docs/TRACEABILITY.md:12: FR-0901 is listed twice',
      'docs/TRACEABILITY.md:13: FR-0999 is not defined in specs/009-x/spec.md',
      'docs/TRACEABILITY.md:14: SC-0901 names no test file',
      '009 Example: FR-0902 (defined in specs/009-x/spec.md) has no row',
    ]);
  });

  it("needs a link to the section's own spec", () => {
    expect(traceabilityProblems(doc('', 'No links.'), repo(FILES))).toEqual(['009 Example: no link to specs/009-*/spec.md']);
  });

  it('lists spec folders without a section', () => {
    expect(unmappedSpecs(doc(''), ['009-x', '010-y', 'README.md', '001-z'])).toEqual(['001-z', '010-y']);
  });

  it('passes on the repository itself', () => {
    expect(main()).toBe(0);
  });
});
