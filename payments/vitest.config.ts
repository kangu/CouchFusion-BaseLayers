import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({test:{environment:'node',include:['tests/**/*.spec.ts']},resolve:{alias:{'#database':fileURLToPath(new URL('../database',import.meta.url))}}});
