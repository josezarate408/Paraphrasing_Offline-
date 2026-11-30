// Plain node test harness for Reword's platform-free core.
// Bundled and run by tests/build-and-run.mjs (npm test).
import { deflateRawSync } from 'node:zlib';
import {
	applyRewording,
	buildReplacement,
	findParaphraseMatch,
	replaceSpan,
} from '../src/core/paraphrase';
import { allAlternatives, lookupWord } from '../src/core/bank';
import { chunkText } from '../src/core/chunk';
import { searchPassages } from '../src/core/search';
import type { SearchablePassage } from '../src/core/search';
import {
	docxXmlToText,
	extractText,
	isSupportedFile,
} from '../src/core/extract';
import { PARAPHRASES } from '../src/data';
import { BANK } from '../src/data';
import type { ParaphraseEntry } from '../src/core/types';

let passed = 0;
let failed = 0;

function check(name: string, condition: boolean, detail?: string): void {
	if (condition) {
		passed += 1;
		console.log(`ok - ${name}`);
	} else {
		failed += 1;
		console.error(`FAIL - ${name}${detail ? ` :: ${detail}` : ''}`);
	}
}

function eq(name: string, actual: unknown, expected: unknown): void {
	check(
		name,
		JSON.stringify(actual) === JSON.stringify(expected),
		`expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`,
	);
}

// ---- paraphrase matching ---------------------------------------------------

const synthetic: ParaphraseEntry[] = [
	{
		id: 't1',
		base: '[source] says that [X] is true.',
		category: 'Test',
		keys: ['[source] says [X] is true.'],
		rewordings: ['According to [source], [X].', '[source] states that [X].'],
	},
];

const exact = findParaphraseMatch(
	'Smith says that the effect is true.',
	synthetic,
);
check('paraphrase exact base matches', exact !== null);
eq('paraphrase exact captures', exact?.captures, ['Smith', 'the effect']);
eq(
	'paraphrase rewording fills by name',
	exact ? applyRewording(exact, 'According to [source], [X].') : '',
	'According to Smith, the effect.',
);

const variant = findParaphraseMatch('Smith says the effect is true.', synthetic);
check('paraphrase variant key matches', variant !== null);
eq('paraphrase variant entry', variant?.entry.id, 't1');

const containedText =
	'Earlier work matters here. Smith says that the effect is true. We build on it.';
const contained = findParaphraseMatch(containedText, synthetic);
check('paraphrase contained matches', contained !== null);
if (contained) {
	eq(
		'paraphrase contained span text',
		containedText.slice(contained.start, contained.end),
		'Smith says that the effect is true.',
	);
	const swapped = replaceSpan(
		containedText,
		contained.start,
		contained.end,
		buildReplacement(contained, 'According to [source], [X].'),
	);
	eq(
		'paraphrase contained swap',
		swapped,
		'Earlier work matters here. According to Smith, the effect. We build on it.',
	);
}

const miss = findParaphraseMatch(
	'The cat sat on the mat yesterday afternoon.',
	synthetic,
);
eq('paraphrase honest miss', miss, null);

// Real shipped data: the free-standing example phrase from the library.
const realHit = findParaphraseMatch(
	'Most researchers agree that the treatment works.',
	PARAPHRASES,
);
check('paraphrase real data hit', realHit !== null);
check(
	'paraphrase real data category',
	(realHit?.entry.rewordings.length ?? 0) >= 3,
);

// ---- shipped data integrity ---------------------------------------------------

eq('paraphrase library size', PARAPHRASES.length, 204);
check(
	'paraphrase entries all have 3+ rewordings',
	PARAPHRASES.every((e) => e.rewordings.length >= 3),
);
eq('word bank entries', BANK.length, 1245);
eq(
	'word bank alternatives',
	BANK.reduce((sum, e) => sum + e.alternatives.length, 0),
	6213,
);
check(
	'word bank distinct headwords',
	new Set(BANK.map((e) => e.headword.toLowerCase())).size >= 1198,
);
check(
	'word bank entries all carry a register and group',
	BANK.every((e) => e.register.length > 0 && e.group.length > 0),
);

// ---- synonyms ------------------------------------------------------------------

const head = lookupWord('affect', BANK);
eq('synonyms headword kind', head.kind, 'headword');
check(
	'synonyms headword alternatives include influence',
	allAlternatives(head).some((a) => a.alternative === 'influence'),
);
eq('synonyms lookup is case-insensitive', lookupWord('Affect', BANK).kind, 'headword');

const reverse = lookupWord('bear on', BANK);
eq('synonyms reverse kind', reverse.kind, 'reverse');
check(
	'synonyms reverse finds affect',
	reverse.matches.some((e) => e.headword === 'affect'),
);
eq('synonyms no-hit', lookupWord('xylophone', BANK).kind, 'none');

// Bank v3 spot lookups: new academic and general material.
const acadVerb = lookupWord('hypothesize', BANK);
eq('synonyms academic verb kind', acadVerb.kind, 'headword');
check(
	'synonyms academic verb alternatives include postulate',
	allAlternatives(acadVerb).some((a) => a.alternative === 'postulate'),
);
check(
	'synonyms academic verb register is Academic',
	acadVerb.matches.every((e) => e.register === 'Academic'),
);
const acadNoun = lookupWord('framework', BANK);
check(
	'synonyms academic noun alternatives include scaffold',
	allAlternatives(acadNoun).some((a) => a.alternative === 'scaffold'),
);
const acadAdj = lookupWord('empirical', BANK);
check(
	'synonyms academic adjective alternatives include observational',
	allAlternatives(acadAdj).some((a) => a.alternative === 'observational'),
);
const generalVerb = lookupWord('break', BANK);
eq('synonyms general verb kind', generalVerb.kind, 'headword');
check(
	'synonyms general verb register is General',
	generalVerb.matches.some((e) => e.register === 'General'),
);
const newReverse = lookupWord('scrutinize', BANK);
eq('synonyms new reverse kind', newReverse.kind, 'reverse');
check(
	'synonyms new reverse finds examine',
	newReverse.matches.some((e) => e.headword === 'examine'),
);

// ---- chunking --------------------------------------------------------------------

const passages = chunkText(
	'First paragraph has several words in it.\n\nSecond paragraph follows here.\n\n\nThird one closes it out.',
	'doc1',
);
eq('chunking paragraph count', passages.length, 3);
eq('chunking stable ids', passages[1]?.id, 'doc1-p1');

const longSentence = 'This sentence is here to fill space in a paragraph. ';
const longPassages = chunkText(longSentence.repeat(30), 'doc2');
check(
	'chunking splits long paragraphs',
	longPassages.length > 1 &&
		longPassages.every((p) => p.text.length <= 750),
	`got ${longPassages.length} passages`,
);

// ---- search ------------------------------------------------------------------------

const searchable: SearchablePassage[] = [
	{
		passage: { id: 'a-p0', text: 'The treatment reduced symptoms over time.' },
		documentTitle: 'Paper A',
		documentId: 'a',
		libraryName: 'Lib',
	},
	{
		passage: {
			id: 'b-p0',
			text: 'Symptoms were recorded weekly. The treatment group improved and the treatment effect held.',
		},
		documentTitle: 'Paper B',
		documentId: 'b',
		libraryName: 'Lib',
	},
	{
		passage: { id: 'c-p0', text: 'Nothing relevant appears in this passage.' },
		documentTitle: 'Paper C',
		documentId: 'c',
		libraryName: 'Lib',
	},
];
const results = searchPassages(searchable, 'treatment');
eq('search finds matching passages only', results.length, 2);
eq('search ranks frequency first', results[0]?.documentId, 'b');
const phraseResults = searchPassages(searchable, 'treatment effect held');
eq('search phrase match ranks first', phraseResults[0]?.documentId, 'b');
eq('search empty query', searchPassages(searchable, '  ').length, 0);

// ---- extraction ----------------------------------------------------------------------

eq(
	'extract supports docx',
	isSupportedFile('paper.docx') && isSupportedFile('notes.md'),
	true,
);
eq('extract rejects pdf', isSupportedFile('paper.pdf'), false);

const txt = await extractText(
	'notes.txt',
	new TextEncoder().encode('Plain text body.').buffer,
);
eq('extract txt', txt, 'Plain text body.');

eq(
	'docx xml to text keeps paragraphs',
	docxXmlToText(
		'<w:p><w:r><w:t>First para.</w:t></w:r></w:p><w:p><w:r><w:t>Second &amp; last.</w:t></w:r></w:p>',
	),
	'First para.\n\nSecond & last.',
);

// Build a tiny .docx (zip) in memory: one stored and one deflated entry.
function buildZip(entries: { name: string; data: Uint8Array; deflate: boolean }[]): ArrayBuffer {
	const encoder = new TextEncoder();
	const chunks: Uint8Array[] = [];
	const central: Uint8Array[] = [];
	let offset = 0;
	for (const entry of entries) {
		const nameBytes = encoder.encode(entry.name);
		const stored = entry.deflate ? deflateRawSync(entry.data) : entry.data;
		const method = entry.deflate ? 8 : 0;
		const local = new Uint8Array(30 + nameBytes.length);
		const lv = new DataView(local.buffer);
		lv.setUint32(0, 0x04034b50, true);
		lv.setUint16(8, method, true);
		lv.setUint32(18, stored.length, true);
		lv.setUint32(22, entry.data.length, true);
		lv.setUint16(26, nameBytes.length, true);
		local.set(nameBytes, 30);
		chunks.push(local, stored);

		const cd = new Uint8Array(46 + nameBytes.length);
		const cv = new DataView(cd.buffer);
		cv.setUint32(0, 0x02014b50, true);
		cv.setUint16(10, method, true);
		cv.setUint32(20, stored.length, true);
		cv.setUint32(24, entry.data.length, true);
		cv.setUint16(28, nameBytes.length, true);
		cv.setUint32(42, offset, true);
		cd.set(nameBytes, 46);
		central.push(cd);
		offset += local.length + stored.length;
	}
	const centralStart = offset;
	let centralSize = 0;
	for (const cd of central) centralSize += cd.length;
	const eocd = new Uint8Array(22);
	const ev = new DataView(eocd.buffer);
	ev.setUint32(0, 0x06054b50, true);
	ev.setUint16(10, entries.length, true);
	ev.setUint32(12, centralSize, true);
	ev.setUint32(16, centralStart, true);
	const all = [...chunks, ...central, eocd];
	const total = all.reduce((sum, c) => sum + c.length, 0);
	const out = new Uint8Array(total);
	let pos = 0;
	for (const chunk of all) {
		out.set(chunk, pos);
		pos += chunk.length;
	}
	return out.buffer;
}

const documentXml =
	'<w:document><w:body><w:p><w:r><w:t>Docx paragraph one.</w:t></w:r></w:p><w:p><w:r><w:t>Docx paragraph two.</w:t></w:r></w:p></w:body></w:document>';
for (const deflate of [false, true]) {
	const docx = buildZip([
		{
			name: 'word/document.xml',
			data: new TextEncoder().encode(documentXml),
			deflate,
		},
	]);
	const extracted = await extractText('paper.docx', docx);
	eq(
		`extract docx (${deflate ? 'deflated' : 'stored'})`,
		extracted,
		'Docx paragraph one.\n\nDocx paragraph two.',
	);
}

let threw = false;
try {
	await extractText('paper.pdf', new ArrayBuffer(4));
} catch {
	threw = true;
}
check('extract pdf throws honestly', threw);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
