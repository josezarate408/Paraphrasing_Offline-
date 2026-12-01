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
import {
	cycleSwap,
	isPassageSelection,
	paraphrasePassage,
	renderPassage,
	revertSwap,
} from '../src/core/passage';
import type { PassageSwap } from '../src/core/passage';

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
eq('word bank entries', BANK.length, 1566);
eq(
	'word bank alternatives',
	BANK.reduce((sum, e) => sum + e.alternatives.length, 0),
	7881,
);
check(
	'word bank distinct headwords',
	new Set(BANK.map((e) => e.headword.toLowerCase())).size >= 1519,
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

// Bank v4 spot lookups: academic deepening material.
const v4Methods = lookupWord('methodology', BANK);
eq('synonyms v4 methodology kind', v4Methods.kind, 'headword');
check(
	'synonyms v4 methodology alternatives include research design',
	allAlternatives(v4Methods).some((a) => a.alternative === 'research design'),
);
check(
	'synonyms v4 methodology register is Academic',
	v4Methods.matches.every((e) => e.register === 'Academic'),
);
const v4Adverb = lookupWord('arguably', BANK);
eq('synonyms v4 arguably kind', v4Adverb.kind, 'headword');
check(
	'synonyms v4 arguably alternatives include plausibly',
	allAlternatives(v4Adverb).some((a) => a.alternative === 'plausibly'),
);
check(
	'synonyms v4 arguably group is Academic adverbs',
	v4Adverb.matches.some((e) => e.group === 'Academic adverbs'),
);
const v4Cohort = lookupWord('cohort', BANK);
check(
	'synonyms v4 cohort alternatives include study group',
	allAlternatives(v4Cohort).some((a) => a.alternative === 'study group'),
);
const v4Rebuttal = lookupWord('rebuttal', BANK);
check(
	'synonyms v4 rebuttal alternatives include counterargument',
	allAlternatives(v4Rebuttal).some((a) => a.alternative === 'counterargument'),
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

// ---- whole-passage paraphrase -------------------------------------------------

function passageSwaps(text: string, version = 1): PassageSwap[] {
	const result = paraphrasePassage(text, PARAPHRASES, BANK, version);
	return result.segments.flatMap((segment) =>
		segment.type === 'swap' ? [segment.swap] : [],
	);
}

const passageText =
	'The research team used interviews to examine how teachers help students in the classroom. Teachers value the approach because it is important for their daily practice.';
const passageResult = paraphrasePassage(passageText, PARAPHRASES, BANK, 1);
const passageRender = renderPassage(passageResult);
check('passage produces swaps', passageSwaps(passageText).length >= 6);
check(
	'passage word swap lands: used becomes applied',
	passageRender.includes('applied'),
	passageRender,
);
check(
	'passage word swap lands: examine becomes study',
	passageRender.includes('to study how'),
	passageRender,
);
check(
	'passage word swap lands: help becomes support',
	passageRender.includes('teachers support students'),
	passageRender,
);
check(
	'passage word swap lands: important becomes central',
	passageRender.includes('is central'),
	passageRender,
);
check(
	'passage word swap lands: because becomes since',
	passageRender.includes('since it is central'),
	passageRender,
);
check(
	'passage uncovered words survive: teachers',
	passageRender.includes('teachers'),
	passageRender,
);
check(
	'passage uncovered words survive: students',
	passageRender.includes('students'),
	passageRender,
);
check(
	'passage render keeps the rest of the passage intact',
	passageRender.includes('in the classroom.') &&
		passageRender.includes('for their daily'),
	passageRender,
);

// Bank v4 headwords swap inside a whole passage: methodology and cohort
// are v4-only entries.
const v4PassageText =
	'The methodology guided the cohort through each phase of the study.';
const v4PassageResult = paraphrasePassage(v4PassageText, PARAPHRASES, BANK, 1);
const v4PassageRender = renderPassage(v4PassageResult);
const v4PassageSwaps = v4PassageResult.segments.flatMap((segment) =>
	segment.type === 'swap' ? [segment.swap] : [],
);
check(
	'passage v4 word swap lands: methodology becomes method',
	v4PassageSwaps.some((swap) => swap.original === 'methodology') &&
		v4PassageRender.includes('The method guided'),
	v4PassageRender,
);
check(
	'passage v4 word swap lands: cohort becomes group',
	v4PassageSwaps.some((swap) => swap.original === 'cohort') &&
		v4PassageRender.includes('guided the group'),
	v4PassageRender,
);
const v4RebuttalRender = renderPassage(
	paraphrasePassage(
		'The rebuttal answered the critics of the new study design.',
		PARAPHRASES,
		BANK,
		1,
	),
);
check(
	'passage v4 word swap lands: rebuttal becomes counterargument',
	v4RebuttalRender.includes('The counterargument answered'),
	v4RebuttalRender,
);

// Phrase swap wins over a word swap inside the same span.
const phraseText =
	'The groups differed at the start. As a result, the second group improved.';
const phraseResult = paraphrasePassage(phraseText, PARAPHRASES, BANK, 1);
const phraseRender = renderPassage(phraseResult);
const phraseSwaps = phraseResult.segments.flatMap((segment) =>
	segment.type === 'swap' ? [segment.swap] : [],
);
check(
	'passage phrase swap lands: as a result becomes in consequence',
	phraseRender.includes('In consequence,'),
	phraseRender,
);
check(
	'passage phrase span is a single swap',
	phraseSwaps.some((swap) => swap.original === 'As a result'),
);
check(
	'passage word inside a phrase span is not swapped separately',
	!phraseSwaps.some((swap) => swap.original === 'result'),
);

// A library sentence pattern swaps as a phrase inside a longer passage.
const libraryText =
	'Most researchers agree that the treatment works. The treatment helps patients in the trial.';
const libraryResult = paraphrasePassage(libraryText, PARAPHRASES, BANK, 1);
const librarySwaps = libraryResult.segments.flatMap((segment) =>
	segment.type === 'swap' ? [segment.swap] : [],
);
check(
	'passage library pattern swaps as one phrase',
	librarySwaps.some((swap) => swap.groupKey.startsWith('phrase:')),
	JSON.stringify(librarySwaps.map((s) => s.groupKey)),
);
check(
	'passage library render differs from the original sentence',
	renderPassage(libraryResult) !== libraryText,
	renderPassage(libraryResult),
);

// A library phrase swap covers the whole sentence, not a fragment.
check(
	'passage library swap original is the whole sentence',
	librarySwaps.some(
		(swap) =>
			swap.original ===
			'Most researchers agree that the treatment works.',
	),
	JSON.stringify(librarySwaps.map((s) => s.original)),
);

// Connective entries never swap as bare words: the ordinal "first" and
// its kin are ordinary words too often to risk.
const firstText =
	'The first case study used family knowledge to help other recipients.';
check(
	'passage connective word is left alone',
	!passageSwaps(firstText).some((swap) => swap.original === 'first'),
);

// Plural inflection never doubles an s: funds and means stay whole.
const resourceSwaps = passageSwaps('The resources grew over time.').filter(
	(swap) => swap.original === 'resources',
);
check(
	'passage plural options keep s-final stems whole',
	resourceSwaps.length === 1 &&
		resourceSwaps[0]!.options.includes('funds') &&
		resourceSwaps[0]!.options.includes('means') &&
		!resourceSwaps[0]!.options.some((option) => option.includes('ses')),
	JSON.stringify(resourceSwaps[0]?.options),
);

// Capitalization is preserved on a swapped word.
const capText = 'Used well, the method helps teachers.';
const capRender = renderPassage(
	paraphrasePassage(capText, PARAPHRASES, BANK, 1),
);
check(
	'passage capitalization kept on swap',
	capRender.startsWith('Applied well,'),
	capRender,
);

// Version 2 picks different alternatives where they exist.
const versionText = 'The team used the method in two schools.';
const version1 = renderPassage(
	paraphrasePassage(versionText, PARAPHRASES, BANK, 1),
);
const version2 = renderPassage(
	paraphrasePassage(versionText, PARAPHRASES, BANK, 2),
);
check('passage version 1 uses first alternatives', version1.includes('applied'), version1);
check('passage version 2 uses next alternatives', version2.includes('employed'), version2);
check('passage versions differ', version1 !== version2, `${version1} vs ${version2}`);

// The same source word takes the same replacement within one version.
const consistencyText = 'Teachers use records when they use them in class.';
const consistencyRender = renderPassage(
	paraphrasePassage(consistencyText, PARAPHRASES, BANK, 1),
);
eq(
	'passage same word same replacement',
	(consistencyRender.match(/\bapply\b/g) ?? []).length,
	2,
);
check(
	'passage same word not split across alternatives',
	!consistencyRender.includes('employ'),
	consistencyRender,
);

// Per-word cycle walks the alternatives, then restores the original.
const cycleResult = paraphrasePassage(versionText, PARAPHRASES, BANK, 1);
const usedSwap = cycleResult.segments.flatMap((segment) =>
	segment.type === 'swap' ? [segment.swap] : [],
).find((swap) => swap.original === 'used');
check('passage cycle target swap exists', usedSwap !== undefined);
if (usedSwap) {
	cycleSwap(cycleResult, usedSwap.id);
	check(
		'passage cycle moves to the next alternative',
		renderPassage(cycleResult).includes('employed'),
		renderPassage(cycleResult),
	);
	// The bank v4 pool for "use" has more than two alternatives, so walk
	// the cycle until it wraps back to the original wording.
	let restored = false;
	for (let i = 0; i < 10 && !restored; i += 1) {
		cycleSwap(cycleResult, usedSwap.id);
		const rendered = renderPassage(cycleResult);
		restored =
			rendered.includes('used the method') ||
			rendered.includes('used the approach');
	}
	check(
		'passage cycle past the last alternative restores the original',
		restored,
		renderPassage(cycleResult),
	);
}

// Revert restores one word without touching the others.
const revertResult = paraphrasePassage(versionText, PARAPHRASES, BANK, 1);
const methodSwap = revertResult.segments.flatMap((segment) =>
	segment.type === 'swap' ? [segment.swap] : [],
).find((swap) => swap.original === 'method');
check('passage revert target swap exists', methodSwap !== undefined);
if (methodSwap) {
	revertSwap(revertResult, methodSwap.id);
	const reverted = renderPassage(revertResult);
	check(
		'passage revert restores the original word only',
		reverted.includes('used the method') === false &&
			reverted.includes('applied the method'),
		reverted,
	);
}

// Applying replaces exactly the selected span and nothing around it.
const noteText = `Intro line.\n\n${versionText}\n\nClosing line.`;
const noteStart = noteText.indexOf(versionText);
const applied = replaceSpan(
	noteText,
	noteStart,
	noteStart + versionText.length,
	renderPassage(paraphrasePassage(versionText, PARAPHRASES, BANK, 1)),
);
check(
	'passage apply replaces exactly the selected span',
	applied.startsWith('Intro line.\n\n') &&
		applied.endsWith('\n\nClosing line.') &&
		applied.includes('applied the approach'),
	applied,
);

// Deterministic: the same input and version give the same output twice.
eq(
	'passage engine is deterministic',
	renderPassage(paraphrasePassage(passageText, PARAPHRASES, BANK, 1)),
	passageRender,
);

// Selection routing: short selections stay with the library flow.
eq(
	'routing short library sentence stays short',
	isPassageSelection('Smith says that the effect is true.'),
	false,
);
eq('routing fragment stays short', isPassageSelection('the effect is true'), false);
eq(
	'routing a full sentence is a passage',
	isPassageSelection(
		'This study examined how recipients use their own personal experiences and strengths to navigate systems.',
	),
	true,
);
eq('routing the DACA paragraph is a passage', isPassageSelection(passageText), true);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
