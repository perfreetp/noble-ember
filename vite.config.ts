import { defineConfig } from 'vitest/config';

export default defineConfig({
  server: {
    port: 5173,
    host: '127.0.0.1',
  },
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
  },
});
