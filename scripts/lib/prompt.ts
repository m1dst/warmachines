/** Minimal interactive prompts (only used when stdin is a TTY and --yes was not given). */
import { createInterface } from 'node:readline/promises';

export const interactive = (): boolean => Boolean(process.stdin.isTTY) && !process.argv.includes('--yes') && !process.env.CI;

export async function ask(question: string, fallback = ''): Promise<string> {
  if (!interactive()) return fallback;
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    const answer = (await rl.question(`${question}${fallback ? ` [${fallback}]` : ''}: `)).trim();
    return answer || fallback;
  } finally {
    rl.close();
  }
}

export async function confirm(question: string, fallback = false): Promise<boolean> {
  if (!interactive()) return fallback;
  const a = (await ask(`${question} (y/n)`, fallback ? 'y' : 'n')).toLowerCase();
  return a === 'y' || a === 'yes';
}

export async function choose<T extends string>(question: string, options: readonly T[], fallback: T): Promise<T> {
  if (!interactive()) return fallback;
  for (;;) {
    const a = (await ask(`${question} (${options.join('/')})`, fallback)) as T;
    if (options.includes(a)) return a;
    console.log(`  Please answer one of: ${options.join(', ')}`);
  }
}

export const log = {
  step: (n: number, total: number, msg: string) => console.log(`\n[${n}/${total}] ${msg}`),
  ok: (msg: string) => console.log(`  ✓ ${msg}`),
  info: (msg: string) => console.log(`  • ${msg}`),
  warn: (msg: string) => console.log(`  ! ${msg}`),
};
