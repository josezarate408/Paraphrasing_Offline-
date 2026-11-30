// Library and document bookkeeping over the plugin data object.

import type {
	ImportedDocument,
	Library,
	RewordData,
} from './core/types';
import type { SearchablePassage } from './core/search';

let idCounter = 0;

export function uniqueId(prefix: string): string {
	idCounter += 1;
	return `${prefix}-${Date.now().toString(36)}-${idCounter.toString(36)}`;
}

export function getActiveLibrary(data: RewordData): Library | null {
	if (data.libraries.length === 0) return null;
	return (
		data.libraries.find((lib) => lib.id === data.activeLibraryId) ??
		data.libraries[0] ??
		null
	);
}

export function addLibrary(data: RewordData, name: string): Library {
	const library: Library = {
		id: uniqueId('lib'),
		name: name.trim() || 'My library',
		documents: [],
	};
	data.libraries.push(library);
	data.activeLibraryId = library.id;
	return library;
}

/** The active library, creating a default one when none exists yet. */
export function ensureLibrary(data: RewordData): Library {
	return getActiveLibrary(data) ?? addLibrary(data, 'My library');
}

export function addDocument(
	data: RewordData,
	libraryId: string,
	document: ImportedDocument,
): void {
	const library = data.libraries.find((lib) => lib.id === libraryId);
	if (library) library.documents.push(document);
}

export function removeDocument(
	data: RewordData,
	libraryId: string,
	documentId: string,
): void {
	const library = data.libraries.find((lib) => lib.id === libraryId);
	if (!library) return;
	library.documents = library.documents.filter(
		(doc) => doc.id !== documentId,
	);
}

/** Every imported passage, tagged with its source for search results. */
export function allSearchable(data: RewordData): SearchablePassage[] {
	const out: SearchablePassage[] = [];
	for (const library of data.libraries) {
		for (const document of library.documents) {
			for (const passage of document.passages) {
				out.push({
					passage,
					documentTitle: document.title,
					documentId: document.id,
					libraryName: library.name,
				});
			}
		}
	}
	return out;
}

export function documentCount(data: RewordData): number {
	return data.libraries.reduce(
		(sum, lib) => sum + lib.documents.length,
		0,
	);
}
