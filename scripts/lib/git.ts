/** Minimal git helpers for CI checks that compare a branch with its base revision. */
import { execFileSync } from 'node:child_process';

export interface ChangedFile {
  /** git name-status letter: A, M, D, R (rename), C (copy), T (type change). */
  status: string;
  path: string;
  /** Original path for renames and copies. */
  from?: string;
}

function git(args: string[], cwd?: string): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

/**
 * Returns the full SHA of `base` if it names a commit in this clone, or null when no base is
 * given, it is the all-zero SHA GitHub sends for a new branch, or it is not present (shallow clone).
 */
export function resolveBase(base: string | undefined, cwd?: string): string | null {
  if (!base || /^0+$/.test(base)) return null;
  try {
    return git(['rev-parse', '--verify', '--quiet', `${base}^{commit}`], cwd).trim() || null;
  } catch {
    return null;
  }
}

/** Files changed between the merge base of `base` and HEAD (three-dot diff), optionally under `paths`. */
export function changedFiles(base: string, cwd?: string, paths: string[] = []): ChangedFile[] {
  const out = git(['diff', '--name-status', '-z', '--no-renames', `${base}...HEAD`, '--', ...paths], cwd);
  const parts = out.split('\0').filter(Boolean);
  const files: ChangedFile[] = [];
  for (let i = 0; i < parts.length;) {
    const status = parts[i++]!;
    if (/^[RC]/.test(status)) {
      const from = parts[i++]!;
      files.push({ status: status[0]!, from, path: parts[i++]! });
    } else {
      files.push({ status: status[0]!, path: parts[i++]! });
    }
  }
  return files;
}
