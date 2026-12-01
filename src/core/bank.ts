// Word bank lookup: exact headword first, then a reverse lookup for a
// selection that is itself one of the listed alternatives.

import type { BankEntry } from './types';
import { normalizeText } from './paraphrase';

export interface BankLookup {
	kind: 'headword' | 'reverse' | 'none';
	/** The entries that answer the lookup, in data order. */
	matches: BankEntry[];
}

export function lookupWord(word: string, entries: BankEntry[]): BankLookup {
	const target = normalizeText(word);
	if (!target) return { kind: 'none', matches: [] };

	const headwordMatches = entries.filter(
		(entry) => normalizeText(entry.headword) === target,
	);
	if (headwordMatches.length > 0) {
		return { kind: 'headword', matches: headwordMatches };
	}

	const reverseMatches = entries.filter((entry) =>
		entry.alternatives.some((alt) => normalizeText(alt) === target),
	);
	if (reverseMatches.length > 0) {
		return { kind: 'reverse', matches: reverseMatches };
	}

	return { kind: 'none', matches: [] };
}

const LEADING_MARKS = /^[\s"'“”‘’([{<]+/;
const TRAILING_MARKS = /[\s"'“”‘’)\]}>.,;:!?]+$/;

/**
 * Reduce a raw selection to the single word a synonyms lookup should
 * act on: surrounding whitespace, quotes, brackets, and punctuation are
 * stripped ("use," and '"help"' both resolve). Returns null when what
 * remains is empty or more than one word, so a long selection can never
 * be looked up, or reported, as if it were a word.
 */
export function normalizeLookupWord(raw: string): string | null {
	const word = raw.replace(LEADING_MARKS, '').replace(TRAILING_MARKS, '');
	if (!word) return null;
	if (/\s/.test(word)) return null;
	return word;
}

/** Every alternative offered for a lookup, paired with its entry. */
export function allAlternatives(
	lookup: BankLookup,
): { entry: BankEntry; alternative: string }[] {
	const out: { entry: BankEntry; alternative: string }[] = [];
	for (const entry of lookup.matches) {
		for (const alternative of entry.alternatives) {
			out.push({ entry, alternative });
		}
	}
	return out;
}
