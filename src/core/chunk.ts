// Split imported document text into paragraph-sized passages.

import type { Passage } from './types';

const MAX_PASSAGE_CHARS = 700;

/**
 * Chunk plain text into passages. Paragraphs are kept whole unless one is
 * very long, in which case it is split at sentence boundaries. Ids are
 * stable for a given document: `${documentId}-p${index}`.
 */
export function chunkText(text: string, documentId: string): Passage[] {
	const paragraphs = text
		.replace(/\r\n/g, '\n')
		.split(/\n\s*\n/)
		.map((p) => p.replace(/\s+/g, ' ').trim())
		.filter((p) => p.length > 0);

	const chunks: string[] = [];
	for (const paragraph of paragraphs) {
		if (paragraph.length <= MAX_PASSAGE_CHARS) {
			chunks.push(paragraph);
			continue;
		}
		const sentences = paragraph.match(/[^.!?]+[.!?]+["']?|[^.!?]+$/g) ?? [
			paragraph,
		];
		let current = '';
		for (const sentence of sentences) {
			const piece = sentence.trim();
			if (!piece) continue;
			if (current && current.length + piece.length + 1 > MAX_PASSAGE_CHARS) {
				chunks.push(current);
				current = piece;
			} else {
				current = current ? `${current} ${piece}` : piece;
			}
		}
		if (current) chunks.push(current);
	}

	return chunks.map((chunkTextValue, i) => ({
		id: `${documentId}-p${i}`,
		text: chunkTextValue,
	}));
}
