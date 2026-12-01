// Whole-passage paraphrase engine.
//
// Given a passage (a sentence or more), produce a reworked version driven
// only by the bundled data: phrase patterns from the paraphrase library
// and the word bank's multi-word entries first (longest span wins), then
// word-level swaps from the word bank everywhere else. The result is a
// list of segments the panel renders as an inline diff: the original
// struck through, the replacement after it.
//
// Choices are deterministic for a given version. Another version advances
// every choice to the next alternative. Within one version, the same
// source word always takes the same replacement. A word the bank does not
// cover, or whose alternative cannot be inflected to match, is left
// exactly as written rather than risk broken text.

import type { BankEntry, ParaphraseEntry } from './types';
import {
	buildReplacement,
	findParaphraseMatch,
	findWholeMatch,
} from './paraphrase';
import type { ParaphraseMatch } from './paraphrase';

export interface PassageSwap {
	id: number;
	/** Swaps sharing a group key share one choice, so a repeated source
	 * always takes the same replacement within a version. */
	groupKey: string;
	/** The exact original text of this occurrence. */
	original: string;
	/** The rendered replacement for each option, for this occurrence. */
	options: string[];
	/** Parallel to options: the group-level option index of each. */
	optionIds: number[];
}

export type PassageSegment =
	| { type: 'text'; text: string }
	| { type: 'swap'; swap: PassageSwap };

export interface PassageGroup {
	/** How many options the group offers across its occurrences. */
	optionCount: number;
	/** The chosen option index, or -1 when the group shows the original. */
	choice: number;
}

export interface PassageResult {
	segments: PassageSegment[];
	groups: Map<string, PassageGroup>;
	version: number;
	swapCount: number;
}

/** True when a selection is long enough to take the whole-passage flow:
 * a full sentence of ten or more words, or a long run of text. Shorter
 * selections stay with the library-match flow. */
export function isPassageSelection(text: string): boolean {
	const trimmed = text.trim();
	if (!trimmed) return false;
	const words = trimmed.split(/\s+/).length;
	if (words < 10) return false;
	if (/[.!?](?=\s|$)/.test(trimmed)) return true;
	return words >= 25;
}

/**
 * Routing for the panel: a selection takes the whole-passage flow when
 * it is passage-sized, or when it runs to more than one word and the
 * paraphrase library has no match for it. A multi-word selection that
 * misses the library paraphrases here instead of dead-ending at a
 * "not in the library" note.
 */
export function shouldUsePassage(
	text: string,
	paraphraseEntries: ParaphraseEntry[],
): boolean {
	if (isPassageSelection(text)) return true;
	if (text.trim().split(/\s+/).filter(Boolean).length < 2) return false;
	return findParaphraseMatch(text, paraphraseEntries) === null;
}

// ---- shared helpers ---------------------------------------------------------

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Match the replacement's capitalization to the original's. */
function capitalizeLike(original: string, replacement: string): string {
	if (!original || !replacement) return replacement;
	if (
		original.length > 1 &&
		original === original.toUpperCase() &&
		/[A-Z]/.test(original)
	) {
		return replacement.toUpperCase();
	}
	const first = original.charAt(0);
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return replacement.charAt(0).toUpperCase() + replacement.slice(1);
	}
	return replacement;
}

// ---- inflection ---------------------------------------------------------------

type Inflection = 'base' | 's' | 'past' | 'ing';

interface WordAnalysis {
	headword: string;
	inflection: Inflection;
}

function undouble(stem: string): string | null {
	if (stem.length >= 3) {
		const last = stem.charAt(stem.length - 1);
		const prev = stem.charAt(stem.length - 2);
		if (last === prev && !'aeiou'.includes(last)) return stem.slice(0, -1);
	}
	return null;
}

/**
 * Reduce a token to a bank headword plus the inflection it carries, using
 * only regular derivations. Anything irregular is left alone.
 */
function analyzeWord(
	lower: string,
	index: Map<string, BankEntry[]>,
): WordAnalysis | null {
	if (index.has(lower)) return { headword: lower, inflection: 'base' };
	const candidates: WordAnalysis[] = [];
	const add = (base: string, inflection: Inflection) => {
		if (base.length >= 3) candidates.push({ headword: base, inflection });
	};
	if (lower.endsWith('ies') && lower.length > 4) {
		add(lower.slice(0, -3) + 'y', 's');
	}
	if (lower.endsWith('ied') && lower.length > 4) {
		add(lower.slice(0, -3) + 'y', 'past');
	}
	if (lower.endsWith('ing') && lower.length > 4) {
		add(lower.slice(0, -3) + 'e', 'ing');
		add(lower.slice(0, -3), 'ing');
		const cut = undouble(lower.slice(0, -3));
		if (cut) add(cut, 'ing');
	}
	if (lower.endsWith('ed') && lower.length > 3) {
		add(lower.slice(0, -1), 'past');
		add(lower.slice(0, -2), 'past');
		const cut = undouble(lower.slice(0, -2));
		if (cut) add(cut, 'past');
	}
	if (lower.endsWith('es') && lower.length > 3) {
		add(lower.slice(0, -1), 's');
		add(lower.slice(0, -2), 's');
	}
	if (lower.endsWith('s') && !lower.endsWith('ss') && lower.length > 3) {
		add(lower.slice(0, -1), 's');
	}
	for (const candidate of candidates) {
		if (index.has(candidate.headword)) return candidate;
	}
	return null;
}

function needsDoubling(stem: string): boolean {
	const vowelGroups = stem.match(/[aeiou]+/g)?.length ?? 0;
	return vowelGroups === 1 && /[^aeiou][aeiou][^aeiouwxy]$/.test(stem);
}

/**
 * Inflect an alternative stem to match the source word's form, or return
 * null when the honest answer is to leave the word unchanged (for example
 * stems ending in c, whose past tense inserts a k).
 */
function inflect(stem: string, inflection: Inflection): string | null {
	if (inflection === 'base') return stem;
	if (stem.endsWith('c')) return null;
	if (inflection === 's') {
		if (/(?:ss|x|z|ch|sh)$/.test(stem)) return stem + 'es';
		// A stem already ending in a single s (funds, means) reads as
		// plural already; adding es would break it.
		if (stem.endsWith('s')) return stem;
		if (/[^aeiou]y$/.test(stem)) return stem.slice(0, -1) + 'ies';
		return stem + 's';
	}
	if (inflection === 'past') {
		if (stem.endsWith('e')) return stem + 'd';
		if (/[^aeiou]y$/.test(stem)) return stem.slice(0, -1) + 'ied';
		if (needsDoubling(stem)) {
			return stem + stem.charAt(stem.length - 1) + 'ed';
		}
		return stem + 'ed';
	}
	if (stem.endsWith('ie')) return stem.slice(0, -2) + 'ying';
	if (stem.endsWith('e') && !/(?:ee|ye|oe)$/.test(stem)) {
		return stem.slice(0, -1) + 'ing';
	}
	if (needsDoubling(stem)) {
		return stem + stem.charAt(stem.length - 1) + 'ing';
	}
	return stem + 'ing';
}

// ---- option pools --------------------------------------------------------------

const REGISTER_RANK: Record<string, number> = {
	Academic: 0,
	Formal: 1,
	General: 2,
	Professional: 3,
};

/** Entries ordered academic register first, data order within a register. */
function rankedEntries(entries: BankEntry[]): BankEntry[] {
	return entries
		.map((entry, order) => ({ entry, order }))
		.sort(
			(a, b) =>
				(REGISTER_RANK[a.entry.register] ?? 4) -
					(REGISTER_RANK[b.entry.register] ?? 4) ||
				a.order - b.order,
		)
		.map(({ entry }) => entry);
}

/**
 * Alternatives kept out of passage pools because their safety depends on
 * the sense of the source word in its sentence, which the bank does not
 * record. "Contribute" can mean donate when a person gives money, but in
 * "the studies contribute to this research" offering donate or supply
 * would change the meaning; "insight" into a topic is not a perception
 * of it. The synonyms tool still lists these alternatives; the passage
 * engine will not guess with them.
 */
const PASSAGE_EXCLUDED_ALTERNATIVES: Record<string, string[]> = {
	contribute: ['donate', 'supply'],
	insight: ['perception'],
};

/**
 * The single-word alternatives for a headword, academic register first,
 * in data order within a register. Multi-word alternatives only take
 * part through the phrase layer, never as a bare word swap.
 */
function alternativePool(headword: string, entries: BankEntry[]): string[] {
	const excluded = PASSAGE_EXCLUDED_ALTERNATIVES[headword] ?? [];
	const seen = new Set<string>();
	const pool: string[] = [];
	for (const entry of rankedEntries(entries)) {
		for (const alternative of entry.alternatives) {
			const norm = alternative.trim().toLowerCase();
			if (norm === headword) continue;
			if (excluded.includes(norm)) continue;
			if (!/^[a-z][a-z'-]*$/.test(norm)) continue;
			if (seen.has(norm)) continue;
			seen.add(norm);
			pool.push(norm);
		}
	}
	return pool;
}

/** Academic nouns whose plurals no suffix rule produces. */
const IRREGULAR_PLURALS: Record<string, string> = {
	analysis: 'analyses',
	thesis: 'theses',
	hypothesis: 'hypotheses',
	synthesis: 'syntheses',
	emphasis: 'emphases',
	basis: 'bases',
	crisis: 'crises',
	diagnosis: 'diagnoses',
	phenomenon: 'phenomena',
	criterion: 'criteria',
	datum: 'data',
};

/** Regular plural of a single word: study -> studies, box -> boxes. */
function pluralize(word: string): string {
	const irregular = IRREGULAR_PLURALS[word.toLowerCase()];
	if (irregular) {
		return word.charAt(0) === word.charAt(0).toUpperCase() &&
			word.charAt(0) !== word.charAt(0).toLowerCase()
			? irregular.charAt(0).toUpperCase() + irregular.slice(1)
			: irregular;
	}
	if (/[^aeiou]y$/i.test(word)) return word.slice(0, -1) + 'ies';
	if (/(?:s|x|z|ch|sh)$/i.test(word)) return word + 'es';
	return word + 's';
}

// ---- phrase candidates -----------------------------------------------------------

interface PhraseCandidate {
	start: number;
	end: number;
	groupKey: string;
	original: string;
	options: string[];
	optionIds: number[];
}

/** The longest literal run of a pattern, used as a cheap prefilter. */
function longestLiteral(pattern: string): string {
	const runs = pattern
		.split(/\[[^\]]+\]/)
		.map((run) => run.replace(/\s+/g, ' ').trim());
	return runs.sort((a, b) => b.length - a.length)[0] ?? '';
}

/** Sentence spans of a passage, as [start, end) offsets. A span ends at
 * sentence punctuation (plus any closing quotes) or at the text's end. */
function sentenceSpans(text: string): { start: number; end: number }[] {
	const spans: { start: number; end: number }[] = [];
	const boundary = /[.!?]+["'”’)\]]*(?=\s|$)/g;
	let start = 0;
	for (const match of text.matchAll(boundary)) {
		const end = match.index + match[0].length;
		spans.push({ start, end });
		start = end;
	}
	if (start < text.length) spans.push({ start, end: text.length });
	return spans.filter((span) => text.slice(span.start, span.end).trim());
}

/**
 * Library patterns are whole sentences, so in a passage they are matched
 * sentence by sentence with the same whole-text matching the library
 * flow uses. A pattern never swallows a fragment of a sentence.
 */
function paraphraseCandidates(
	text: string,
	entries: ParaphraseEntry[],
): PhraseCandidate[] {
	const out: PhraseCandidate[] = [];
	for (const span of sentenceSpans(text)) {
		const sentence = text.slice(span.start, span.end);
		const collapsed = sentence.replace(/\s+/g, ' ').toLowerCase();
		for (const entry of entries) {
			const patterns = [entry.base, ...entry.keys];
			for (const pattern of patterns) {
				const literal = longestLiteral(pattern);
				if (literal.replace(/[^a-z ]/gi, '').trim().length < 6) continue;
				const probe = literal.toLowerCase().slice(0, 40);
				if (probe && !collapsed.includes(probe)) continue;
				const match = findWholeMatch(sentence, pattern);
				if (!match) continue;
				const capturesClean = match.captures.every(
					(capture) =>
						capture.trim().length > 0 &&
						capture.length <= 120 &&
						!/[.!?]/.test(capture),
				);
				if (!capturesClean) continue;
				const full: ParaphraseMatch = { entry, ...match };
				const options: string[] = [];
				const optionIds: number[] = [];
				entry.rewordings.forEach((rewording, index) => {
					const filled = buildReplacement(full, rewording);
					if (/\[[^\]]+\]/.test(filled)) return;
					if (
						filled.trim().toLowerCase() ===
						match.text.trim().toLowerCase()
					) {
						return;
					}
					options.push(capitalizeLike(match.text, filled));
					optionIds.push(index);
				});
				if (options.length === 0) continue;
				out.push({
					start: span.start + match.start,
					end: span.start + match.end,
					groupKey: `phrase:${entry.id}`,
					original: match.text,
					options,
					optionIds,
				});
			}
		}
	}
	return out;
}

function bankPhraseCandidates(
	text: string,
	entries: BankEntry[],
): PhraseCandidate[] {
	const out: PhraseCandidate[] = [];
	for (const entry of entries) {
		if (!entry.headword.includes(' ')) continue;
		// The final word of the term may carry a regular plural in the
		// text ("case studies" for the headword "case study"); the
		// alternatives then take the same plural, so the phrase still
		// swaps as one unit instead of its parts swapping separately.
		const words = entry.headword.trim().split(/\s+/);
		const lastWord = words[words.length - 1] ?? '';
		const plural = pluralize(lastWord);
		const body = words
			.map((word, index) =>
				index === words.length - 1
					? `(?:${escapeRegExp(word)}|${escapeRegExp(plural)})`
					: escapeRegExp(word),
			)
			.join('\\s+');
		const finder = new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, 'gi');
		for (const match of text.matchAll(finder)) {
			const original = match[0];
			const matchedLast =
				original.split(/\s+/).pop()?.toLowerCase() ?? '';
			const isPlural =
				matchedLast === plural.toLowerCase() &&
				matchedLast !== lastWord.toLowerCase();
			const options: string[] = [];
			const optionIds: number[] = [];
			entry.alternatives.forEach((alternative, index) => {
				const trimmed = alternative.trim();
				if (!trimmed) return;
				if (trimmed.toLowerCase() === entry.headword.toLowerCase()) return;
				let rendered = trimmed;
				if (isPlural) {
					const parts = rendered.split(/\s+/);
					const last = parts.pop() ?? '';
					rendered = [...parts, pluralize(last)].join(' ');
				}
				options.push(capitalizeLike(original, rendered));
				optionIds.push(index);
			});
			if (options.length === 0) continue;
			out.push({
				start: match.index,
				end: match.index + original.length,
				groupKey: `bankphrase:${entry.headword.toLowerCase()}`,
				original,
				options,
				optionIds,
			});
		}
	}
	return out;
}

/**
 * Single words that work as connectives: they carry no inflection and
 * take no arguments, so their whole bank entry, multi-word alternatives
 * included, is safe in the word's slot. These swap through the phrase
 * layer, which is what lets "because" become "owing to the fact that"
 * and "therefore" become "as a result"; the bare-word pool has to refuse
 * multi-word forms, so without this layer those swaps never happen.
 */
const CONNECTIVE_HEADWORDS = new Set([
	'because',
	'whereas',
	'however',
	'therefore',
	'thus',
	'hence',
	'nevertheless',
	'nonetheless',
	'moreover',
	'furthermore',
	'meanwhile',
	'otherwise',
	'instead',
	'despite',
	'during',
]);

function connectiveCandidates(
	text: string,
	entries: BankEntry[],
): PhraseCandidate[] {
	const byHeadword = new Map<string, BankEntry[]>();
	for (const entry of entries) {
		const key = entry.headword.trim().toLowerCase();
		if (key.includes(' ') || !CONNECTIVE_HEADWORDS.has(key)) continue;
		const list = byHeadword.get(key) ?? [];
		list.push(entry);
		byHeadword.set(key, list);
	}
	const out: PhraseCandidate[] = [];
	for (const [headword, headwordEntries] of byHeadword) {
		const seen = new Set<string>();
		const pool: string[] = [];
		for (const entry of rankedEntries(headwordEntries)) {
			for (const alternative of entry.alternatives) {
				const trimmed = alternative.trim();
				const norm = trimmed.toLowerCase();
				if (!trimmed || norm === headword || seen.has(norm)) continue;
				seen.add(norm);
				pool.push(trimmed);
			}
		}
		if (pool.length === 0) continue;
		const finder = new RegExp(
			`(?<![A-Za-z])${escapeRegExp(headword)}(?![A-Za-z])`,
			'gi',
		);
		for (const match of text.matchAll(finder)) {
			const original = match[0];
			out.push({
				start: match.index,
				end: match.index + original.length,
				groupKey: `connective:${headword}`,
				original,
				options: pool.map((option) =>
					capitalizeLike(original, option),
				),
				optionIds: pool.map((_, index) => index),
			});
		}
	}
	return out;
}

/**
 * Fixed compounds whose parts are not independent words: in "work
 * permits" neither part may swap on its own (its parts would give
 * "operate lets"). A matched span is claimed before every layer and
 * rendered exactly as written. The final word may carry a regular
 * plural, as in the example.
 */
const PROTECTED_TERMS = ['work permit'];

function protectedSpans(text: string): { start: number; end: number }[] {
	const spans: { start: number; end: number }[] = [];
	for (const term of PROTECTED_TERMS) {
		const words = term.split(/\s+/);
		const body = words
			.map((word, index) =>
				index === words.length - 1
					? `(?:${escapeRegExp(word)}|${escapeRegExp(pluralize(word))})`
					: escapeRegExp(word),
			)
			.join('\\s+');
		const finder = new RegExp(`(?<![A-Za-z])${body}(?![A-Za-z])`, 'gi');
		for (const match of text.matchAll(finder)) {
			spans.push({
				start: match.index,
				end: match.index + match[0].length,
			});
		}
	}
	return spans;
}

// ---- the engine --------------------------------------------------------------------

/**
 * Rework a whole passage. Pure and deterministic: the same text, data,
 * and version always produce the same result.
 */
export function paraphrasePassage(
	text: string,
	paraphraseEntries: ParaphraseEntry[],
	bankEntries: BankEntry[],
	version: number,
): PassageResult {
	const groups = new Map<string, PassageGroup>();
	const ensureGroup = (key: string, optionCount: number): PassageGroup => {
		const existing = groups.get(key);
		if (existing) {
			existing.optionCount = Math.max(existing.optionCount, optionCount);
			return existing;
		}
		const group: PassageGroup = {
			optionCount,
			choice: optionCount > 0 ? (version - 1) % optionCount : -1,
		};
		groups.set(key, group);
		return group;
	};

	// Phrase layer: longest span wins, then earliest. Protected compound
	// spans are claimed before every candidate, so no layer swaps inside
	// them.
	const candidates = [
		...paraphraseCandidates(text, paraphraseEntries),
		...bankPhraseCandidates(text, bankEntries),
		...connectiveCandidates(text, bankEntries),
	].sort(
		(a, b) =>
			b.end - b.start - (a.end - a.start) ||
			a.start - b.start ||
			a.groupKey.localeCompare(b.groupKey),
	);
	interface PlacedSwap {
		start: number;
		end: number;
		swap: PassageSwap;
	}
	const placed: PlacedSwap[] = [];
	const acceptedSpans: { start: number; end: number }[] = [
		...protectedSpans(text),
	];
	let nextId = 0;
	for (const candidate of candidates) {
		const overlaps = acceptedSpans.some(
			(span) => candidate.start < span.end && candidate.end > span.start,
		);
		if (overlaps) continue;
		acceptedSpans.push({ start: candidate.start, end: candidate.end });
		ensureGroup(
			candidate.groupKey,
			Math.max(...candidate.optionIds) + 1,
		);
		placed.push({
			start: candidate.start,
			end: candidate.end,
			swap: {
				id: nextId++,
				groupKey: candidate.groupKey,
				original: candidate.original,
				options: candidate.options,
				optionIds: candidate.optionIds,
			},
		});
	}

	// Word layer: every token outside an accepted phrase span. Linking
	// phrase entries are connectives, not word swaps: as bare tokens they
	// misfire on ordinary uses (the ordinal "first", the adverb "then"),
	// so they only take part through the phrase layer above.
	const index = new Map<string, BankEntry[]>();
	for (const entry of bankEntries) {
		if (entry.headword.includes(' ')) continue;
		if (entry.group === 'Linking phrases') continue;
		const key = entry.headword.trim().toLowerCase();
		// Connectives are owned by the phrase layer above, whose pool
		// carries their multi-word alternatives.
		if (CONNECTIVE_HEADWORDS.has(key)) continue;
		const list = index.get(key) ?? [];
		list.push(entry);
		index.set(key, list);
	}
	const inPhrase = (start: number, end: number): boolean =>
		acceptedSpans.some((span) => start < span.end && end > span.start);
	const tokenFinder = /[A-Za-z]+(?:['’][A-Za-z]+)?/g;
	for (const match of text.matchAll(tokenFinder)) {
		const token = match[0];
		const start = match.index;
		const end = start + token.length;
		if (inPhrase(start, end)) continue;
		const analysis = analyzeWord(token.toLowerCase(), index);
		if (!analysis) continue;
		const pool = alternativePool(
			analysis.headword,
			index.get(analysis.headword) ?? [],
		);
		if (pool.length === 0) continue;
		const options: string[] = [];
		const optionIds: number[] = [];
		pool.forEach((stem, stemIndex) => {
			const inflected = inflect(stem, analysis.inflection);
			if (!inflected) return;
			if (inflected === token.toLowerCase()) return;
			options.push(capitalizeLike(token, inflected));
			optionIds.push(stemIndex);
		});
		if (options.length === 0) continue;
		const groupKey = `word:${analysis.headword}`;
		ensureGroup(groupKey, pool.length);
		placed.push({
			start,
			end,
			swap: {
				id: nextId++,
				groupKey,
				original: token,
				options,
				optionIds,
			},
		});
	}

	placed.sort((a, b) => a.start - b.start);
	const segments: PassageSegment[] = [];
	let cursor = 0;
	for (const item of placed) {
		if (item.start > cursor) {
			segments.push({ type: 'text', text: text.slice(cursor, item.start) });
		}
		segments.push({ type: 'swap', swap: item.swap });
		cursor = item.end;
	}
	if (cursor < text.length) {
		segments.push({ type: 'text', text: text.slice(cursor) });
	}

	return { segments, groups, version, swapCount: placed.length };
}

/** The text a swap currently contributes: its chosen option, or the
 * original when the group is reverted or the option does not fit this
 * occurrence. */
export function currentReplacement(
	result: PassageResult,
	swap: PassageSwap,
): string {
	const group = result.groups.get(swap.groupKey);
	if (!group || group.choice < 0) return swap.original;
	const at = swap.optionIds.indexOf(group.choice);
	if (at === -1) return swap.original;
	return swap.options[at] ?? swap.original;
}

/** The passage as it will be written back, with current choices. */
export function renderPassage(result: PassageResult): string {
	return result.segments
		.map((segment) =>
			segment.type === 'text'
				? segment.text
				: currentReplacement(result, segment.swap),
		)
		.join('');
}

function findSwap(result: PassageResult, swapId: number): PassageSwap | null {
	for (const segment of result.segments) {
		if (segment.type === 'swap' && segment.swap.id === swapId) {
			return segment.swap;
		}
	}
	return null;
}

/**
 * Advance one swap to its next alternative. The cycle walks this word's
 * own options and then back to the original, so repeated clicking both
 * explores and reverts. The whole group follows, keeping a repeated word
 * consistent.
 */
export function cycleSwap(result: PassageResult, swapId: number): void {
	const swap = findSwap(result, swapId);
	if (!swap) return;
	const group = result.groups.get(swap.groupKey);
	if (!group) return;
	const states = [-1, ...swap.optionIds];
	const current = states.indexOf(group.choice);
	const next = states[(current + 1) % states.length];
	group.choice = next ?? -1;
}

/** Restore one swap's group to the original wording. */
export function revertSwap(result: PassageResult, swapId: number): void {
	const swap = findSwap(result, swapId);
	if (!swap) return;
	const group = result.groups.get(swap.groupKey);
	if (group) group.choice = -1;
}

/**
 * Set one swap's group to a chosen option (an option id from the swap's
 * own list), or back to the original wording with -1. Every occurrence
 * in the group follows, keeping a repeated word consistent. This is the
 * dropdown interaction: the writer picks from the word's alternatives
 * instead of cycling through them blind.
 */
export function setSwapChoice(
	result: PassageResult,
	swapId: number,
	choice: number,
): void {
	const swap = findSwap(result, swapId);
	if (!swap) return;
	const group = result.groups.get(swap.groupKey);
	if (!group) return;
	if (choice === -1 || swap.optionIds.includes(choice)) {
		group.choice = choice;
	}
}

/**
 * Restore every group to the original wording: the starting state of
 * Tap words mode, where the writer builds the rewording word by word.
 */
export function clearChoices(result: PassageResult): void {
	for (const group of result.groups.values()) group.choice = -1;
}
