// Shared data shapes for Reword. No platform imports live in core modules.

export interface ParaphraseEntry {
	id: string;
	base: string;
	category: string;
	keys: string[];
	rewordings: string[];
}

export interface ParaphraseFile {
	version: number;
	categories: string[];
	entries: ParaphraseEntry[];
}

export interface BankEntry {
	headword: string;
	register: string;
	group: string;
	alternatives: string[];
	note?: string;
}

export interface BankFile {
	version: number;
	entries: BankEntry[];
}

export interface Passage {
	id: string;
	text: string;
}

export interface ImportedDocument {
	id: string;
	title: string;
	fileName: string;
	importedAt: number;
	passages: Passage[];
}

export interface Library {
	id: string;
	name: string;
	documents: ImportedDocument[];
}

export type PanelPlacement = 'right' | 'bottom';

export interface RewordData {
	protectedPhrases?: string;
	placement: PanelPlacement;
	libraries: Library[];
	activeLibraryId: string | null;
}

export const DEFAULT_DATA: RewordData = {
	placement: 'right',
	libraries: [],
	activeLibraryId: null,
};
