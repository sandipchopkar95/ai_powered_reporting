import { defineConfig } from 'tsup';
import pkg from './package.json';

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    reporter: 'src/reporter/index.ts',
    fixture: 'src/fixture/index.ts',
  },
  format: ['cjs', 'esm'],
  dts: true,
  sourcemap: true,
  clean: true,
  target: 'node18',
  platform: 'node',
  splitting: false,
  shims: true,
  define: { __PKG_VERSION__: JSON.stringify(pkg.version) },
  external: ['@playwright/test', '@anthropic-ai/sdk', 'openai', 'exceljs'],
});
