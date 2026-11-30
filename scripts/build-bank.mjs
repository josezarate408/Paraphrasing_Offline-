// One-time data preparation: normalize our-bank-v2.json (the word bank built
// for Argument Library) into the flat entry list Reword ships.
// Run: node scripts/build-bank.mjs
// Output: src/data/bank.json with entries of
// { headword, register, group, alternatives, note? }.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sourcePath =
	'/home/hatch/workspace/research/argument-library-feedback-2026-11-29/our-bank-v2.json';
const outPath = join(here, '..', 'src', 'data', 'bank.json');

const raw = JSON.parse(readFileSync(sourcePath, 'utf8'));
const entries = [];

function pushGroup(map, register, group) {
	for (const headword of Object.keys(map)) {
		const item = map[headword];
		const entry = {
			headword,
			register,
			group,
			alternatives: [...item.alternatives],
		};
		if (item.note) entry.note = item.note;
		entries.push(entry);
	}
}

pushGroup(raw.synonyms, 'Academic', 'Synonyms');
for (const groupName of Object.keys(raw.professional)) {
	pushGroup(raw.professional[groupName], 'Professional', groupName);
}
for (const headword of Object.keys(raw.connectives)) {
	entries.push({
		headword,
		register: 'Connective',
		group: 'Linking phrases',
		alternatives: [...raw.connectives[headword]],
	});
}

const totalAlternatives = entries.reduce(
	(sum, e) => sum + e.alternatives.length,
	0,
);
writeFileSync(
	outPath,
	JSON.stringify({ version: 1, entries }, null, '\t') + '\n',
);
console.log(
	`bank.json written: ${entries.length} headwords, ${totalAlternatives} alternatives`,
);
