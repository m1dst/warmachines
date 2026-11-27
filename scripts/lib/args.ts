/** Tiny argv parser: `--flag`, `--key value`, `--key=value`, positional args. */
export interface ParsedArgs {
  _: string[];
  flags: Record<string, string | boolean>;
}

export function parseArgs(argv: string[] = process.argv.slice(2)): ParsedArgs {
  const out: ParsedArgs = { _: [], flags: {} };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--') {
      out._.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq > 0) {
        out.flags[a.slice(2, eq)] = a.slice(eq + 1);
      } else {
        const key = a.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith('--')) {
          out.flags[key] = next;
          i++;
        } else {
          out.flags[key] = true;
        }
      }
    } else {
      out._.push(a);
    }
  }
  return out;
}

export function str(args: ParsedArgs, key: string, fallback?: string): string | undefined {
  const v = args.flags[key];
  return typeof v === 'string' ? v : fallback;
}

export function num(args: ParsedArgs, key: string, fallback: number): number {
  const v = args.flags[key];
  if (typeof v !== 'string') return fallback;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${key} must be a number`);
  return n;
}

export function bool(args: ParsedArgs, key: string): boolean {
  const v = args.flags[key];
  return v === true || v === 'true' || v === '1' || v === 'yes';
}

export function list(args: ParsedArgs, key: string, fallback: string[]): string[] {
  const v = str(args, key);
  return v
    ? v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : fallback;
}
