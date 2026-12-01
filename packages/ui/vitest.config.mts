import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  oxc: { jsx: { runtime: 'automatic' } },
  test: { name: 'ui', environment: 'node', include: ['src/lib/**/*.spec.ts'], watch: false },
});
