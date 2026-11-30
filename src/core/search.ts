// Live search over imported passages. Ranking is simple and predictable:
// an exact phrase match beats scattered terms, and passages mentioning the
// terms more often rank higher.

import type { Passage } from './types';
import { normalizeText } from './paraphrase';

export interface SearchablePassage {
	passage: Passage;
	documentTitle: string;
	documentId: string;
	libraryName: string;
}

export interface SearchResult extends SearchablePassage {
	score: number;
}

function termCounts(text: string, term: string): number {
	if (!term) return 0;
	let count = 0;
	let index = text.indexOf(term);
	while (index !== -1) {
		count += 1;
		index = text.indexOf(term, index + term.length);
	}
	return count;
}

export function searchPassages(
	items: SearchablePassage[],
	query: string,
	limit = 50,
): SearchResult[] {
	const normalizedQuery = normalizeText(query);
	if (!normalizedQuery) return [];
	const terms = normalizedQuery.split(' ').filter(Boolean);

	const results: SearchResult[] = [];
	for (const item of items) {
		const text = normalizeText(item.passage.text);
		let score = 0;
		if (terms.length > 1 && text.includes(normalizedQuery)) {
			score += 25;
		}
		for (const term of terms) {
			score += termCounts(text, term) * 2;
		}
		if (score > 0) results.push({ ...item, score });
	}
	results.sort((a, b) => b.score - a.score);
	return results.slice(0, limit);
}
