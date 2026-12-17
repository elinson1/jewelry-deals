import { defineConfig } from 'vitest/config';

// Separate from vite.config.ts: tests run the server code directly against a temporary local database.
export default defineConfig({ test: { include: ['tests/**/*.test.ts'], testTimeout: 20000, hookTimeout: 60000 } });
