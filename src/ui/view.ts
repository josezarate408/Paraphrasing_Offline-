import {
	Editor,
	EditorPosition,
	ItemView,
	MarkdownView,
	Notice,
	WorkspaceLeaf,
} from 'obsidian';
import type RewordPlugin from '../main';
import { BANK, PARAPHRASES } from '../data';
import {
	buildReplacement,
	findParaphraseMatch,
} from '../core/paraphrase';
import { lookupWord } from '../core/bank';
import {
	currentReplacement,
	cycleSwap,
	isPassageSelection,
	paraphrasePassage,
	renderPassage,
	revertSwap,
} from '../core/passage';
import type { PassageResult } from '../core/passage';
import { chunkText } from '../core/chunk';
import { extractText, fileExtension, isSupportedFile } from '../core/extract';
import { searchPassages } from '../core/search';
import {
	addDocument,
	addLibrary,
	allSearchable,
	documentCount,
	ensureLibrary,
	getActiveLibrary,
	removeDocument,
	uniqueId,
} from '../store';
import type { ImportedDocument } from '../core/types';

export const VIEW_TYPE = 'reword-panel';

interface CapturedTarget {
	editor: Editor;
	from: EditorPosition;
	to: EditorPosition;
	text: string;
}

function matchCase(original: string, replacement: string): string {
	if (!original || !replacement) return replacement;
	const first = original.charAt(0);
	if (first === first.toUpperCase() && first !== first.toLowerCase()) {
		return replacement.charAt(0).toUpperCase() + replacement.slice(1);
	}
	return replacement;
}

interface PassageState {
	result: PassageResult;
	version: number;
	target: CapturedTarget;
}

export class RewordView extends ItemView {
	plugin: RewordPlugin;
	private target: CapturedTarget | null = null;
	private passage: PassageState | null = null;
	private statusEl!: HTMLDivElement;
	private paraphraseResultsEl!: HTMLDivElement;
	private synonymResultsEl!: HTMLDivElement;
	private librarySelectEl!: HTMLSelectElement;
	private documentsEl!: HTMLDivElement;
	private searchInputEl!: HTMLInputElement;
	private searchResultsEl!: HTMLDivElement;
	private fileInputEl!: HTMLInputElement;
	private searchTimer: number | null = null;

	constructor(leaf: WorkspaceLeaf, plugin: RewordPlugin) {
		super(leaf);
		this.plugin = plugin;
	}

	getViewType(): string {
		return VIEW_TYPE;
	}

	getDisplayText(): string {
		return 'Reword';
	}

	getIcon(): string {
		return 'replace';
	}

	async onOpen(): Promise<void> {
		const container = this.containerEl.children[1];
		if (!(container instanceof HTMLElement)) return;
		container.empty();
		container.addClass('reword-panel');
		this.buildHeader(container);
		this.buildParaphraseSection(container);
		this.buildSynonymsSection(container);
		this.buildImportSection(container);
		this.buildSearchSection(container);
		this.registerCaptureListeners();
		this.renderLibraries();
		this.runSearch();
	}

	async onClose(): Promise<void> {
		if (this.searchTimer !== null) {
			window.clearTimeout(this.searchTimer);
			this.searchTimer = null;
		}
	}

	// ---- layout -----------------------------------------------------------

	private buildHeader(container: HTMLElement): void {
		const header = container.createDiv({ cls: 'reword-header' });
		header.createSpan({ text: 'Reword', cls: 'reword-title' });
		const toggle = header.createEl('button', {
			text:
				this.plugin.data.placement === 'right'
					? 'Move to bottom'
					: 'Move to side',
			cls: 'reword-small-button',
		});
		toggle.addEventListener('click', () => {
			void this.plugin.setPlacement(
				this.plugin.data.placement === 'right' ? 'bottom' : 'right',
			);
		});
		this.statusEl = container.createDiv({ cls: 'reword-status' });
	}

	private buildParaphraseSection(container: HTMLElement): void {
		const section = container.createDiv({ cls: 'reword-section' });
		section.createEl('h4', { text: 'Paraphrase' });
		const button = section.createEl('button', {
			text: 'Paraphrase selection',
			cls: 'reword-action-button mod-cta',
		});
		button.addEventListener('click', () => this.runLeadAction('paraphrase'));
		this.paraphraseResultsEl = section.createDiv({
			cls: 'reword-results',
		});
	}

	private buildSynonymsSection(container: HTMLElement): void {
		const section = container.createDiv({ cls: 'reword-section' });
		section.createEl('h4', { text: 'Synonyms' });
		const button = section.createEl('button', {
			text: 'Synonyms for selection',
			cls: 'reword-action-button mod-cta',
		});
		button.addEventListener('click', () => this.runLeadAction('synonyms'));
		this.synonymResultsEl = section.createDiv({ cls: 'reword-results' });
	}

	private buildImportSection(container: HTMLElement): void {
		const section = container.createDiv({ cls: 'reword-section' });
		section.createEl('h4', { text: 'Your documents' });

		const libraryRow = section.createDiv({ cls: 'reword-row' });
		this.librarySelectEl = libraryRow.createEl('select', {
			cls: 'dropdown reword-library-select',
		});
		this.librarySelectEl.addEventListener('change', () => {
			this.plugin.data.activeLibraryId = this.librarySelectEl.value;
			void this.plugin.savePluginData();
			this.renderDocuments();
			this.runSearch();
		});

		const newRow = section.createDiv({ cls: 'reword-row' });
		const nameInput = newRow.createEl('input', {
			cls: 'reword-library-input',
			attr: { type: 'text', placeholder: 'New library name' },
		});
		const addButton = newRow.createEl('button', {
			text: 'Add library',
			cls: 'reword-small-button',
		});
		addButton.addEventListener('click', () => {
			const name = nameInput.value.trim();
			if (!name) {
				this.setStatus('Type a name for the new library first.');
				return;
			}
			addLibrary(this.plugin.data, name);
			nameInput.value = '';
			void this.plugin.savePluginData();
			this.renderLibraries();
			this.setStatus(`Library "${name}" added.`);
		});

		const importButton = section.createEl('button', {
			text: 'Import your writing',
			cls: 'reword-action-button',
		});
		importButton.addEventListener('click', () => this.fileInputEl.click());
		section.createDiv({
			cls: 'reword-note',
			text: 'Import TXT, MD, or DOCX files, or drop them onto this panel. PDF is not yet supported. Imported documents stay on this device.',
		});
		this.documentsEl = section.createDiv({ cls: 'reword-documents' });

		this.fileInputEl = section.createEl('input', {
			cls: 'reword-hidden-input',
			attr: {
				type: 'file',
				accept: '.txt,.md,.markdown,.docx',
				multiple: 'multiple',
			},
		});
		this.fileInputEl.addEventListener('change', () => {
			if (this.fileInputEl.files?.length) {
				void this.handleFiles(this.fileInputEl.files);
			}
			this.fileInputEl.value = '';
		});
		this.registerDomEvent(this.containerEl, 'dragover', (evt) => {
			evt.preventDefault();
		});
		this.registerDomEvent(this.containerEl, 'drop', (evt) => {
			evt.preventDefault();
			const files = evt.dataTransfer?.files;
			if (files?.length) void this.handleFiles(files);
		});
	}

	private buildSearchSection(container: HTMLElement): void {
		const section = container.createDiv({ cls: 'reword-section' });
		section.createEl('h4', { text: 'Search passages' });
		this.searchInputEl = section.createEl('input', {
			cls: 'reword-search-input',
			attr: {
				type: 'text',
				placeholder: 'Search your imported documents',
			},
		});
		this.searchInputEl.addEventListener('input', () => {
			if (this.searchTimer !== null) {
				window.clearTimeout(this.searchTimer);
			}
			this.searchTimer = window.setTimeout(() => this.runSearch(), 120);
		});
		this.searchResultsEl = section.createDiv({ cls: 'reword-results' });
	}

	// ---- editor target capture ---------------------------------------------

	private registerCaptureListeners(): void {
		const capture = () => {
			const view =
				this.app.workspace.getActiveViewOfType(MarkdownView);
			if (!view?.editor) return;
			const text = view.editor.getSelection();
			if (!text) return;
			this.target = {
				editor: view.editor,
				from: view.editor.getCursor('from'),
				to: view.editor.getCursor('to'),
				text,
			};
		};
		this.registerDomEvent(activeDocument, 'mouseup', capture);
		this.registerDomEvent(activeDocument, 'keyup', capture);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', capture),
		);
	}

	private setStatus(text: string): void {
		this.statusEl.setText(text);
	}

	/** Run a lead action. An editor passed by a command wins over the capture. */
	runLeadAction(kind: 'paraphrase' | 'synonyms', editor?: Editor): void {
		if (editor) {
			const text = editor.getSelection();
			if (!text) {
				new Notice('Select some text first, then run the command.');
				return;
			}
			this.target = {
				editor,
				from: editor.getCursor('from'),
				to: editor.getCursor('to'),
				text,
			};
		}
		if (!this.target) {
			this.setStatus(
				'Select some text in your note first, then try again.',
			);
			return;
		}
		if (kind === 'paraphrase') this.runParaphrase();
		else this.runSynonyms();
	}

	// ---- paraphrase ----------------------------------------------------------

	private runParaphrase(): void {
		const target = this.target;
		this.paraphraseResultsEl.empty();
		this.passage = null;
		if (!target) return;
		if (isPassageSelection(target.text)) {
			this.runPassageParaphrase(1);
			return;
		}
		const match = findParaphraseMatch(target.text, PARAPHRASES);
		if (!match) {
			this.paraphraseResultsEl.createDiv({
				cls: 'reword-note',
				text: 'That selection is not in the paraphrase library yet.',
			});
			return;
		}
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-match-line',
			text: `In the library: ${match.entry.base}`,
		});
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-note',
			text: match.entry.category,
		});
		for (const rewording of match.entry.rewordings) {
			const replacement = buildReplacement(match, rewording);
			const button = this.paraphraseResultsEl.createEl('button', {
				text: replacement,
				cls: 'reword-choice-button',
			});
			button.addEventListener('click', () => {
				this.applyParaphraseSwap(replacement);
			});
		}
	}

	private applyParaphraseSwap(replacement: string): void {
		const target = this.target;
		if (!target) return;
		const match = findParaphraseMatch(target.text, PARAPHRASES);
		if (!match) return;
		const { editor } = target;
		const selectionStart = editor.posToOffset(target.from);
		const from = editor.offsetToPos(selectionStart + match.start);
		const to = editor.offsetToPos(selectionStart + match.end);
		editor.replaceRange(replacement, from, to);
		// Select the first placeholder left in the replacement, or the whole
		// replacement, so the writer can keep typing or re-run the action.
		const placeholderAt = replacement.search(/\[[^\]]+\]/);
		const endOffset = selectionStart + match.start + replacement.length;
		if (placeholderAt !== -1) {
			const tokenEnd =
				replacement.indexOf(']', placeholderAt) + 1;
			editor.setSelection(
				editor.offsetToPos(
					selectionStart + match.start + placeholderAt,
				),
				editor.offsetToPos(selectionStart + match.start + tokenEnd),
			);
		} else {
			editor.setSelection(from, editor.offsetToPos(endOffset));
		}
		this.target = {
			editor,
			from: editor.getCursor('from'),
			to: editor.getCursor('to'),
			text: replacement,
		};
		editor.focus();
		this.paraphraseResultsEl.empty();
		this.setStatus('Reworded. The new wording is selected.');
	}

	// ---- whole-passage paraphrase ----------------------------------------------

	private runPassageParaphrase(version: number): void {
		const target = this.target;
		if (!target) return;
		const result = paraphrasePassage(
			target.text,
			PARAPHRASES,
			BANK,
			version,
		);
		this.passage = { result, version, target };
		this.renderPassagePreview();
	}

	private renderPassagePreview(): void {
		const state = this.passage;
		this.paraphraseResultsEl.empty();
		if (!state) return;
		const { result } = state;
		if (result.swapCount === 0) {
			this.paraphraseResultsEl.createDiv({
				cls: 'reword-note',
				text: 'Nothing in that passage has a library or word bank swap yet.',
			});
			return;
		}
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-match-line',
			text: `Paraphrase preview, version ${state.version}`,
		});
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-note',
			text: 'Click a green word to cycle its alternatives. Keep clicking to restore the original word, or right-click a word to restore it at once.',
		});
		const preview = this.paraphraseResultsEl.createDiv({
			cls: 'reword-passage-preview',
		});
		for (const segment of result.segments) {
			if (segment.type === 'text') {
				preview.createSpan({ text: segment.text });
				continue;
			}
			const swap = segment.swap;
			const group = result.groups.get(swap.groupKey);
			const reverted = !group || group.choice < 0;
			if (reverted) {
				const original = preview.createSpan({
					text: swap.original,
					cls: 'reword-reverted',
					attr: { title: 'Original wording. Click to swap it again.' },
				});
				original.addEventListener('click', () => {
					cycleSwap(result, swap.id);
					this.renderPassagePreview();
				});
				continue;
			}
			const wrap = preview.createSpan({ cls: 'reword-swap' });
			wrap.createSpan({ text: swap.original, cls: 'reword-original' });
			wrap.createSpan({ text: ' ' });
			const replacement = wrap.createSpan({
				text: currentReplacement(result, swap),
				cls: 'reword-replacement',
				attr: { title: 'Click for the next alternative.' },
			});
			replacement.addEventListener('click', () => {
				cycleSwap(result, swap.id);
				this.renderPassagePreview();
			});
			replacement.addEventListener('contextmenu', (evt) => {
				evt.preventDefault();
				revertSwap(result, swap.id);
				this.renderPassagePreview();
			});
		}
		const actions = this.paraphraseResultsEl.createDiv({
			cls: 'reword-passage-actions',
		});
		const another = actions.createEl('button', {
			text: 'Another version',
			cls: 'reword-small-button',
		});
		another.addEventListener('click', () => {
			this.target = state.target;
			this.runPassageParaphrase(state.version + 1);
		});
		const apply = actions.createEl('button', {
			text: 'Apply',
			cls: 'reword-small-button mod-cta',
		});
		apply.addEventListener('click', () => this.applyPassage());
		const discard = actions.createEl('button', {
			text: 'Discard',
			cls: 'reword-small-button',
		});
		discard.addEventListener('click', () => {
			this.passage = null;
			this.paraphraseResultsEl.empty();
			this.setStatus('Paraphrase preview discarded.');
		});
	}

	private applyPassage(): void {
		const state = this.passage;
		if (!state) return;
		const { editor } = state.target;
		const finalText = renderPassage(state.result);
		editor.replaceRange(finalText, state.target.from, state.target.to);
		const startOffset = editor.posToOffset(state.target.from);
		editor.setSelection(
			state.target.from,
			editor.offsetToPos(startOffset + finalText.length),
		);
		this.target = {
			editor,
			from: editor.getCursor('from'),
			to: editor.getCursor('to'),
			text: finalText,
		};
		this.passage = null;
		this.paraphraseResultsEl.empty();
		editor.focus();
		this.setStatus('Paraphrase applied.');
	}

	// ---- synonyms ------------------------------------------------------------

	private runSynonyms(): void {
		const target = this.target;
		this.synonymResultsEl.empty();
		if (!target) return;
		const word = target.text.trim();
		const lookup = lookupWord(word, BANK);
		if (lookup.kind === 'none') {
			this.synonymResultsEl.createDiv({
				cls: 'reword-note',
				text: `No word bank entry for "${word}" yet.`,
			});
			return;
		}
		if (lookup.kind === 'reverse') {
			this.synonymResultsEl.createDiv({
				cls: 'reword-match-line',
				text: `"${word}" is listed as an alternative for:`,
			});
		}
		for (const entry of lookup.matches) {
			const block = this.synonymResultsEl.createDiv({
				cls: 'reword-bank-block',
			});
			block.createDiv({
				cls: 'reword-match-line',
				text: `${entry.headword} · ${entry.register} · ${entry.group}`,
			});
			if (entry.note) {
				block.createDiv({ cls: 'reword-note', text: entry.note });
			}
			const select = block.createEl('select', {
				cls: 'dropdown reword-synonym-select',
			});
			select.createEl('option', {
				text: 'Choose a replacement',
				attr: { value: '' },
			});
			const options: string[] =
				lookup.kind === 'reverse'
					? [entry.headword, ...entry.alternatives]
					: [...entry.alternatives];
			for (const option of options) {
				select.createEl('option', {
					text: option,
					attr: { value: option },
				});
			}
			select.addEventListener('change', () => {
				if (select.value) {
					this.applySynonymSwap(select.value);
				}
			});
		}
	}

	private applySynonymSwap(alternative: string): void {
		const target = this.target;
		if (!target) return;
		const { editor } = target;
		const replacement = matchCase(target.text.trim(), alternative);
		editor.replaceRange(replacement, target.from, target.to);
		const startOffset = editor.posToOffset(target.from);
		editor.setCursor(editor.offsetToPos(startOffset + replacement.length));
		this.target = null;
		editor.focus();
		this.synonymResultsEl.empty();
		this.setStatus(`Swapped in "${replacement}".`);
	}

	// ---- import and libraries -------------------------------------------------

	private async handleFiles(files: FileList | File[]): Promise<void> {
		const library = ensureLibrary(this.plugin.data);
		let imported = 0;
		for (const file of Array.from(files)) {
			if (!isSupportedFile(file.name)) {
				new Notice(
					fileExtension(file.name) === 'pdf'
						? `Skipped ${file.name}: PDF is not yet supported.`
						: `Skipped ${file.name}: only TXT, MD, and DOCX files can be imported.`,
				);
				continue;
			}
			try {
				const buffer = await file.arrayBuffer();
				const text = await extractText(file.name, buffer);
				if (!text) {
					new Notice(`No readable text found in ${file.name}.`);
					continue;
				}
				const documentId = uniqueId('doc');
				const document: ImportedDocument = {
					id: documentId,
					title: file.name.replace(/\.[^.]+$/, ''),
					fileName: file.name,
					importedAt: Date.now(),
					passages: chunkText(text, documentId),
				};
				addDocument(this.plugin.data, library.id, document);
				imported += 1;
				new Notice(
					`Imported ${file.name} (${document.passages.length} passages).`,
				);
			} catch (err) {
				new Notice(
					`Could not import ${file.name}: ${err instanceof Error ? err.message : 'unknown error'}`,
				);
			}
		}
		if (imported > 0) {
			await this.plugin.savePluginData();
			this.renderLibraries();
			this.runSearch();
		}
	}

	private renderLibraries(): void {
		this.librarySelectEl.empty();
		for (const library of this.plugin.data.libraries) {
			this.librarySelectEl.createEl('option', {
				text: library.name,
				attr: { value: library.id },
			});
		}
		const active = getActiveLibrary(this.plugin.data);
		if (active) this.librarySelectEl.value = active.id;
		this.renderDocuments();
	}

	private renderDocuments(): void {
		this.documentsEl.empty();
		const library = getActiveLibrary(this.plugin.data);
		if (!library || library.documents.length === 0) {
			this.documentsEl.createDiv({
				cls: 'reword-note',
				text: 'No documents imported yet.',
			});
			return;
		}
		for (const document of library.documents) {
			const row = this.documentsEl.createDiv({ cls: 'reword-row' });
			row.createSpan({
				text: `${document.title} · ${document.passages.length} passages`,
				cls: 'reword-document-line',
			});
			const remove = row.createEl('button', {
				text: 'Remove',
				cls: 'reword-small-button',
			});
			remove.addEventListener('click', () => {
				removeDocument(this.plugin.data, library.id, document.id);
				void this.plugin.savePluginData();
				this.renderDocuments();
				this.runSearch();
			});
		}
	}

	// ---- search and insert ------------------------------------------------------

	private runSearch(): void {
		if (!this.searchResultsEl) return;
		this.searchResultsEl.empty();
		const query = this.searchInputEl?.value ?? '';
		const all = allSearchable(this.plugin.data);
		if (!query.trim()) {
			this.searchResultsEl.createDiv({
				cls: 'reword-note',
				text:
					all.length === 0
						? 'Import a document and its passages can be searched here.'
						: `${all.length} passages from ${documentCount(this.plugin.data)} documents are ready to search.`,
			});
			return;
		}
		const results = searchPassages(all, query);
		if (results.length === 0) {
			this.searchResultsEl.createDiv({
				cls: 'reword-note',
				text: 'No passages match that search.',
			});
			return;
		}
		for (const result of results) {
			const card = this.searchResultsEl.createDiv({
				cls: 'reword-result-card',
			});
			card.createDiv({
				cls: 'reword-passage',
				text: result.passage.text,
			});
			card.createDiv({
				cls: 'reword-source',
				text: `${result.documentTitle} · ${result.libraryName}`,
			});
			const insert = card.createEl('button', {
				text: 'Insert',
				cls: 'reword-small-button',
			});
			insert.addEventListener('click', () => {
				this.insertPassage(
					result.passage.text,
					result.documentTitle,
				);
			});
		}
	}

	private insertPassage(passageText: string, documentTitle: string): void {
		const editor =
			this.target?.editor ??
			this.app.workspace.getActiveViewOfType(MarkdownView)?.editor;
		if (!editor) {
			new Notice('Open a note and click into it first, then insert.');
			return;
		}
		const cursor = editor.getCursor();
		const insertText = `${passageText}\n(Source: ${documentTitle})`;
		editor.replaceRange(insertText, cursor);
		const newPos = editor.offsetToPos(
			editor.posToOffset(cursor) + insertText.length,
		);
		editor.setCursor(newPos);
		this.target = null;
		editor.focus();
		this.setStatus(`Inserted a passage from ${documentTitle}.`);
	}
}
