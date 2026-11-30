// Bundle the TypeScript tests with esbuild and run them in this process.
import esbuild from 'esbuild';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const outDir = mkdtempSync(join(tmpdir(), 'reword-tests-'));
const outfile = join(outDir, 'run-tests.bundle.mjs');

await esbuild.build({
	entryPoints: ['tests/run-tests.ts'],
	bundle: true,
	format: 'esm',
	platform: 'node',
	target: 'node20',
	outfile,
	logLevel: 'warning',
});

await import(pathToFileURL(outfile).href);
