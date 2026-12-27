import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Some tests play thousands of games. The usual 5 seconds is too tight on a busy computer.
    testTimeout: 30_000,
  },
});
