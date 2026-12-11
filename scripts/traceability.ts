/**
 * npm run traceability: checks the links in docs/TRACEABILITY.md (Constitution: requirements carry
 * stable IDs and that file maps them to tests). For each spec section ("## NNN Name") it checks that:
 * - the linked spec and ADR files exist;
 * - every functional requirement (FR-) defined in the spec has a row, and every row names a
 *   requirement (FR- or SC-) the spec defines, once;
 * - every row names a test file, unless it says the requirement is checked by hand;
 * - every file a row names (a backticked path, or a markdown link) exists.
 * Specs without a section yet are listed as a note, not a failure (see the file's introduction).
 * Exit: 0 ok, 1 problems found.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isMain } from './lib/cli.js';

export const TRACEABILITY = 'docs/TRACEABILITY.md';

export interface Section {
  /** Spec number, e.g. "016". */
  number: string;
  title: string;
  /** Repository-relative paths of the files linked in the section's introduction. */
  links: string[];
  /** `manual`: the row says it is checked by hand, so it may name no test file. */
  rows: { id: string; line: number; files: string[]; manual: boolean }[];
}

const ID = /^(?:FR|SC)-\d+[a-z]?$/;
/** A backticked repository path: no spaces, at least one folder, a file extension. */
const PATH = /^[\w.@-]+(?:\/[\w.@-]+)+\.\w+$/;

/** Repository-relative path of a markdown link target written in a file at `from`. */
function resolveLink(from: string, target: string): string {
  return posix.normalize(posix.join(posix.dirname(from), target.split('#')[0]!));
}

function markdownLinks(text: string, from: string): string[] {
  return [...text.matchAll(/\]\(([^)\s]+)\)/g)]
    .map((m) => m[1]!)
    .filter((t) => !/^[a-z]+:/i.test(t) && !t.startsWith('#'))
    .map((t) => resolveLink(from, t));
}

/** The spec sections of docs/TRACEABILITY.md, with their rows and the files each names. */
export function parseTraceability(doc: string, from = TRACEABILITY): Section[] {
  const sections: Section[] = [];
  let current: Section | null = null;
  doc.split(/\r?\n/).forEach((text, i) => {
    const heading = /^## (\d{3}) (.+)$/.exec(text);
    if (heading) {
      current = { number: heading[1]!, title: heading[2]!.trim(), links: [], rows: [] };
      sections.push(current);
      return;
    }
    if (!current) return;
    const cells = /^\|(.*)\|\s*$/
      .exec(text)?.[1]
      ?.split('|')
      .map((c) => c.trim());
    if (cells && ID.test(cells[0]!)) {
      const tests = cells.slice(2).join('|');
      const files = [...[...tests.matchAll(/`([^`]+)`/g)].map((m) => m[1]!).filter((p) => PATH.test(p)), ...markdownLinks(tests, from)];
      current.rows.push({ id: cells[0]!, line: i + 1, files, manual: /by hand|manual/i.test(tests) });
    } else if (!cells) {
      current.links.push(...markdownLinks(text, from));
    }
  });
  return sections;
}

/** Requirement IDs a spec defines (`**FR-1601**`, `**SC-1601**`). */
export function specIds(spec: string): string[] {
  const ids: string[] = [];
  // `**FR-1601**`, or a range such as `**FR-001–FR-005**` (en dash or hyphen), which defines each ID in it.
  for (const m of spec.matchAll(/\*\*((FR|SC)-(\d+)[a-z]?)(?:\s*[–-]\s*\2-(\d+))?\*\*/g)) {
    if (!m[4]) {
      ids.push(m[1]!);
      continue;
    }
    const width = m[3]!.length;
    for (let n = Number(m[3]); n <= Number(m[4]); n++) ids.push(`${m[2]}-${String(n).padStart(width, '0')}`);
  }
  return [...new Set(ids)];
}

export interface Repo {
  exists(path: string): boolean;
  read(path: string): string;
}

/** Every broken link in the document, as messages naming the line where possible. */
export function traceabilityProblems(doc: string, repo: Repo): string[] {
  const problems: string[] = [];
  for (const s of parseTraceability(doc)) {
    const where = `${s.number} ${s.title}`;
    for (const link of s.links) if (!repo.exists(link)) problems.push(`${where}: linked file ${link} does not exist`);
    const spec = s.links.find((l) => /^specs\/[^/]+\/spec\.md$/.test(l) && l.startsWith(`specs/${s.number}-`));
    if (!spec) {
      problems.push(`${where}: no link to specs/${s.number}-*/spec.md`);
      continue;
    }
    if (!repo.exists(spec)) continue;
    const defined = specIds(repo.read(spec));
    const seen = new Set<string>();
    for (const row of s.rows) {
      if (seen.has(row.id)) problems.push(`${TRACEABILITY}:${row.line}: ${row.id} is listed twice`);
      seen.add(row.id);
      if (!defined.includes(row.id)) problems.push(`${TRACEABILITY}:${row.line}: ${row.id} is not defined in ${spec}`);
      if (row.files.length === 0 && !row.manual) problems.push(`${TRACEABILITY}:${row.line}: ${row.id} names no test file`);
      for (const f of row.files) if (!repo.exists(f)) problems.push(`${TRACEABILITY}:${row.line}: ${row.id} names ${f}, which does not exist`);
    }
    for (const id of defined) if (id.startsWith('FR-') && !seen.has(id)) problems.push(`${where}: ${id} (defined in ${spec}) has no row`);
  }
  return problems;
}

/** Spec folders with no section in the document yet. */
export function unmappedSpecs(doc: string, specDirs: string[]): string[] {
  const mapped = new Set(parseTraceability(doc).map((s) => s.number));
  return specDirs.filter((d) => /^\d{3}-/.test(d) && !mapped.has(d.slice(0, 3))).sort();
}

export function main(root = join(dirname(fileURLToPath(import.meta.url)), '..')): number {
  const repo: Repo = { exists: (p) => existsSync(join(root, p)), read: (p) => readFileSync(join(root, p), 'utf8') };
  if (!repo.exists(TRACEABILITY)) {
    console.error(`✗ ${TRACEABILITY} not found`);
    return 1;
  }
  const doc = repo.read(TRACEABILITY);
  const problems = traceabilityProblems(doc, repo);
  const sections = parseTraceability(doc);
  const todo = unmappedSpecs(
    doc,
    readdirSync(join(root, 'specs'), { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name),
  );
  for (const p of problems) console.error(`✗ ${p}`);
  if (todo.length) console.log(`Note: no section yet for ${todo.length} earlier spec(s): ${todo.map((d) => d.slice(0, 3)).join(', ')}`);
  if (problems.length) {
    console.error(`\n✗ ${problems.length} problem(s) in ${TRACEABILITY}`);
    return 1;
  }
  const rows = sections.reduce((n, s) => n + s.rows.length, 0);
  console.log(`✓ ${TRACEABILITY}: ${sections.length} spec(s), ${rows} requirement(s), every link checked`);
  return 0;
}

if (isMain(import.meta.url)) process.exit(main());
