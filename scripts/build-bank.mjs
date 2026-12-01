// Build the shipped word bank (src/data/bank.json) from the canonical
// source, data/bank-v4.json, whose entries are authored in
// data/parts-v4/*.json and assembled by scripts/assemble-bank-v4.py. The
// shipped file keeps the flat
// entry list shape: { headword, register, group, alternatives, note? }.
// Run: node scripts/build-bank.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath = join(here, '..', 'data', 'bank-v4.json');
const outPath = join(here, '..', 'src', 'data', 'bank.json');

const REGISTERS = new Set([
	'Academic',
	'General',
	'Formal',
	'Informal',
	'Professional',
]);

const raw = JSON.parse(readFileSync(sourcePath, 'utf8'));
const entries = [];
const seenPairs = new Set();

for (const item of raw.entries) {
	const headword = String(item.headword).replace(/\s+/g, ' ').trim();
	const register = String(item.register).trim();
	const group = String(item.group).replace(/\s+/g, ' ').trim();
	if (!headword || !REGISTERS.has(register) || !group) {
		throw new Error(`bad entry: ${JSON.stringify(item)}`);
	}
	const pairKey = `${headword.toLowerCase()}|${group}`;
	if (seenPairs.has(pairKey)) {
		throw new Error(`duplicate entry for ${pairKey}`);
	}
	seenPairs.add(pairKey);

	const seen = new Set();
	const alternatives = [];
	for (const alt of item.alternatives) {
		const cleaned = String(alt).replace(/\s+/g, ' ').trim();
		const key = cleaned.toLowerCase();
		if (!cleaned || key === headword.toLowerCase() || seen.has(key)) continue;
		seen.add(key);
		alternatives.push(cleaned);
	}
	if (alternatives.length < 2) {
		throw new Error(`too few alternatives for ${headword} (${group})`);
	}
	const entry = { headword, register, group, alternatives };
	if (item.note) entry.note = String(item.note).replace(/\s+/g, ' ').trim();
	entries.push(entry);
}

const totalAlternatives = entries.reduce(
	(sum, e) => sum + e.alternatives.length,
	0,
);
writeFileSync(
	outPath,
	JSON.stringify({ version: 4, entries }, null, '\t') + '\n',
);
console.log(
	`bank.json written: ${entries.length} entries, ${totalAlternatives} alternatives`,
);
