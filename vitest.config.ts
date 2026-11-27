import { existsSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

const optionalProjects = ['apps/web/vitest.config.ts', 'apps/worker/vitest.config.ts'].filter((p) => existsSync(p));

export default defineConfig({
  test: {
    projects: [
      { test: { name: 'shared', root: 'packages/shared', include: ['test/**/*.test.ts'] } },
      { test: { name: 'game-engine', root: 'packages/game-engine', include: ['test/**/*.test.ts'] } },
      { test: { name: 'adif-parser', root: 'packages/adif-parser', include: ['test/**/*.test.ts'] } },
      { test: { name: 'scripts', root: 'scripts', include: ['test/**/*.test.ts'], passWithNoTests: true } },
      ...optionalProjects,
    ],
  },
});
