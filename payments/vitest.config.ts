import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({test:{environment:'node',include:['tests/**/*.spec.ts']},resolve:{alias:{'#imports':fileURLToPath(new URL('../_tests/stubs/imports.ts',import.meta.url)),'#database':fileURLToPath(new URL('../database',import.meta.url))}}});
