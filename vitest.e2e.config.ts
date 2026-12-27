import { defineConfig } from 'vitest/config';

// End-to-end tests drive the production build in real browsers. Run `npm run test:e2e`.
export default defineConfig({
  test: {
    include: ['e2e/**/*.e2e.ts'],
    environment: 'node',
    testTimeout: 60_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    // `critical` marks what runs on every pull request. Everything runs on main and on a manual run.
    tags: [{ name: 'critical', description: 'Flows and guarantees that must never break' }],
  },
});
