import { build } from 'esbuild';
import path from 'node:path';

await build({
  entryPoints: [path.resolve('worker/src/index.ts')],
  bundle: true,
  format: 'esm',
  platform: 'neutral',
  target: 'es2022',
  charset: 'utf8',
  mainFields: ['module', 'main'],
  conditions: ['worker', 'browser', 'import'],
  outfile: path.resolve('dist/worker/index.js'),
  minify: true,
});

console.log('Bundled dist/worker/index.js successfully.');
