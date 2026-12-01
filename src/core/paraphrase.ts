// Paraphrase matching over the bundled paraphrase library.
//
// A library pattern is a sentence with placeholders such as [source] or [X].
// Matching turns a pattern into a regular expression whose placeholders
// capture whatever the writer actually typed, so a rewording can be filled
// with the writer's own words. Match order: exact base, listed variant,
// then a contained phrase anywhere inside the selection (longest wins).

import type { ParaphraseEntry } from './types';

export interface ParaphraseMatch {
	entry: ParaphraseEntry;
	/** Start offset of the matched span inside the selection. */
	start: number;
	/** End offset (exclusive) of the matched span inside the selection. */
	end: number;
	/** The matched text itself. */
	text: string;
	/** Placeholder names of the winning pattern, in order. */
	placeholders: string[];
	/** Captured filler text for each placeholder, in order. */
	captures: string[];
}

const PLACEHOLDER_RE = /\[[^\]]+\]/g;

export function normalizeText(value: string): string {
	return value
		.replace(/[‘’]/g, "'")
		.replace(/[“”]/g, '"')
		.replace(/\s+/g, ' ')
		.trim()
		.toLowerCase();
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface CompiledPattern {
	body: string;
	placeholders: string[];
}

function compilePattern(pattern: string): CompiledPattern {
	const placeholders: string[] = [];
	let source = '';
	let lastIndex = 0;
	for (const match of pattern.matchAll(PLACEHOLDER_RE)) {
		source += escapeRegExp(pattern.slice(lastIndex, match.index));
		placeholders.push(match[0]);
		source += '(.+?)';
		lastIndex = match.index + match[0].length;
	}
	source += escapeRegExp(pattern.slice(lastIndex));
	// A trailing sentence mark in the pattern is optional in the text, so a
	// selection that drops it still matches. The mark reaches this point
	// escaped (backslash plus mark), so both characters come off.
	if (/\\[.!?]$/.test(source)) {
		source = source.slice(0, -2) + '[.!?]?';
	}
	return { body: source, placeholders };
}

function matchPattern(
	selection: string,
	pattern: string,
	requireWhole: boolean,
): Omit<ParaphraseMatch, 'entry'> | null {
	const { body, placeholders } = compilePattern(pattern);
	if (requireWhole) {
		const lead = selection.length - selection.trimStart().length;
		const core = selection.trim();
		const match = new RegExp(`^(?:${body})$`, 'is').exec(core);
		if (!match) return null;
		return {
			start: lead,
			end: lead + match[0].length,
			text: match[0],
			placeholders,
			captures: match.slice(1).map((c) => c.trim()),
		};
	}
	// Contained: try the pattern at every plausible start (string start, or
	// after whitespace or an opening quote or bracket) with a sticky regex,
	// and keep the tightest span. A plain leftmost search lets a leading
	// placeholder capture swallow the sentences before the phrase.
	const sticky = new RegExp(`${body}[.!?]?(?=[\\s,;:]|$)`, 'iys');
	let bestMatch: RegExpExecArray | null = null;
	for (let start = 0; start < selection.length; start++) {
		if (start > 0 && !/[\s([{"'“‘]/.test(selection.charAt(start - 1))) {
			continue;
		}
		sticky.lastIndex = start;
		const candidate = sticky.exec(selection);
		if (
			candidate &&
			(bestMatch === null || candidate[0].length < bestMatch[0].length)
		) {
			bestMatch = candidate;
		}
	}
	if (!bestMatch) return null;
	return {
		start: bestMatch.index,
		end: bestMatch.index + bestMatch[0].length,
		text: bestMatch[0],
		placeholders,
		captures: bestMatch.slice(1).map((c) => c.trim()),
	};
}

/**
 * Match one pattern against a whole text (a single sentence, in the
 * whole-passage engine), or null. The pattern must consume the sentence,
 * so a trailing placeholder cannot stop early and capture a fragment.
 */
export function findWholeMatch(
	text: string,
	pattern: string,
): Omit<ParaphraseMatch, 'entry'> | null {
	if (!normalizeText(text)) return null;
	return matchPattern(text, pattern, true);
}

/**
 * Find the best paraphrase match for a selection, or null when the
 * selection is not in the library.
 */
export function findParaphraseMatch(
	selection: string,
	entries: ParaphraseEntry[],
): ParaphraseMatch | null {
	if (!normalizeText(selection)) return null;

	// 1. Exact base, then 2. exact listed variant.
	for (const entry of entries) {
		const hit = matchPattern(selection, entry.base, true);
		if (hit) return { entry, ...hit };
	}
	for (const entry of entries) {
		for (const key of entry.keys) {
			const hit = matchPattern(selection, key, true);
			if (hit) return { entry, ...hit };
		}
	}

	// 3. Contained phrase: the pattern appears inside a longer selection.
	// The longest matched span wins; bases are considered first, so they
	// beat variants of the same length.
	let best: ParaphraseMatch | null = null;
	const consider = (entry: ParaphraseEntry, pattern: string) => {
		const hit = matchPattern(selection, pattern, false);
		if (!hit) return;
		const length = hit.end - hit.start;
		const bestLength = best ? best.end - best.start : -1;
		if (length > bestLength) {
			best = { entry, ...hit };
		}
	};
	for (const entry of entries) consider(entry, entry.base);
	for (const entry of entries) {
		for (const key of entry.keys) consider(entry, key);
	}
	return best;
}

/**
 * Fill a rewording with the fillers captured from the matched text.
 * Placeholders are matched by name first, then by position.
 */
export function applyRewording(
	match: ParaphraseMatch,
	rewording: string,
): string {
	const byName = new Map<string, string>();
	match.placeholders.forEach((name, i) => {
		if (!byName.has(name)) byName.set(name, match.captures[i] ?? '');
	});
	let position = 0;
	return rewording.replace(PLACEHOLDER_RE, (token) => {
		const named = byName.get(token);
		if (named !== undefined && named !== '') return named;
		const fallback = match.captures[position] ?? token;
		position += 1;
		return fallback;
	});
}

/**
 * The final replacement text for a swap. If the matched text ended with a
 * sentence mark and the filled rewording does not, the mark is kept.
 */
export function buildReplacement(
	match: ParaphraseMatch,
	rewording: string,
): string {
	const filled = applyRewording(match, rewording);
	const trailing = /[.!?]$/.exec(match.text.trimEnd());
	if (trailing && !/[.!?]$/.test(filled.trimEnd())) {
		return filled + trailing[0];
	}
	return filled;
}

/** Replace a span inside a larger text. */
export function replaceSpan(
	text: string,
	start: number,
	end: number,
	replacement: string,
): string {
	return text.slice(0, start) + replacement + text.slice(end);
}
