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
import { lookupWord, normalizeLookupWord } from '../core/bank';
import {
	clearChoices,
	currentReplacement,
	paraphrasePassage,
	renderPassage,
	setSwapChoice,
	shouldUsePassage,
} from '../core/passage';
import type { PassageResult, PassageSwap } from '../core/passage';
import { checkApplyTarget, resolveTarget } from '../core/target';
import type { LiveTarget } from '../core/target';
import { chunkText } from '../core/chunk';
import { extractText, fileExtension, isSupportedFile } from '../core/extract';
import { addDocument, ensureLibrary, uniqueId } from '../store';
import type { ImportedDocument } from '../core/types';

export const VIEW_TYPE = 'reword-panel';

interface CapturedTarget {
	editor: Editor;
	from: EditorPosition;
	to: EditorPosition;
	text: string;
	/** Path of the file the editor showed at capture time, if known. */
	filePath: string | null;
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

interface TapState {
	result: PassageResult;
	target: CapturedTarget;
}

export class RewordView extends ItemView {
	plugin: RewordPlugin;
	private target: CapturedTarget | null = null;
	private passage: PassageState | null = null;
	private tap: TapState | null = null;
	private openDropdown: { result: PassageResult; swapId: number } | null =
		null;
	private statusEl!: HTMLDivElement;
	private workingBoxEl!: HTMLDivElement;
	private paraphraseResultsEl!: HTMLDivElement;
	private synonymResultsEl!: HTMLDivElement;
	private fileInputEl!: HTMLInputElement;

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
		this.registerCaptureListeners();
		this.renderWorkingBox();
	}

	// ---- layout -----------------------------------------------------------

	private buildHeader(container: HTMLElement): void {
		const header = container.createDiv({ cls: 'reword-header' });
		header.createSpan({ text: 'Academic Writing', cls: 'reword-title' });
		const toggle = header.createEl('button', {
			text:
				this.plugin.data.placement === 'right'
					? 'Move to bottom'
					: 'Move to side',
			cls: 'reword-toggle-button',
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
		this.workingBoxEl = section.createDiv({ cls: 'reword-working-box' });

		const captureRow = section.createDiv({ cls: 'reword-button-row' });
		const useSelection = captureRow.createEl('button', {
			text: 'Use selection',
			cls: 'reword-dark-button',
		});
		useSelection.addEventListener('click', () => this.useSelection());
		const tapWords = captureRow.createEl('button', {
			text: 'Tap words',
			cls: 'reword-dark-button',
		});
		tapWords.addEventListener('click', () => this.startTapWords());

		const actionRow = section.createDiv({ cls: 'reword-button-row' });
		const paraphrase = actionRow.createEl('button', {
			text: 'Paraphrase',
			cls: 'reword-dark-button',
		});
		paraphrase.addEventListener('click', () =>
			this.runLeadAction('paraphrase'),
		);
		const another = actionRow.createEl('button', {
			text: 'Another version',
			cls: 'reword-dark-button',
		});
		another.addEventListener('click', () => this.anotherVersion());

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
		const importButton = section.createEl('button', {
			text: 'Import your writing',
			cls: 'reword-quiet-button',
		});
		importButton.addEventListener('click', () => this.fileInputEl.click());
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

	// ---- editor target capture ---------------------------------------------
	//
	// The capture cache alone is not enough: once the panel holds focus,
	// the editor is no longer the active view and a cache built from
	// "the active view" reads nothing. So every action first re-reads
	// the editors live, scanning all open markdown views for a current
	// selection, and the cache only fills the gap when no editor can be
	// read at all.

	private scanLiveTarget(): LiveTarget<CapturedTarget> {
		const views: MarkdownView[] = [];
		const active = this.app.workspace.getActiveViewOfType(MarkdownView);
		if (active) views.push(active);
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (
				leaf.view instanceof MarkdownView &&
				!views.includes(leaf.view)
			) {
				views.push(leaf.view);
			}
		}
		if (views.length === 0) return { kind: 'unavailable' };
		for (const view of views) {
			const text = view.editor.getSelection();
			if (text) {
				return {
					kind: 'found',
					target: {
						editor: view.editor,
						from: view.editor.getCursor('from'),
						to: view.editor.getCursor('to'),
						text,
						filePath: view.file?.path ?? null,
					},
				};
			}
		}
		return { kind: 'empty' };
	}

	private registerCaptureListeners(): void {
		const capture = () => {
			const live = this.scanLiveTarget();
			if (live.kind === 'found') {
				this.target = live.target;
				if (!this.passage && !this.tap) this.renderWorkingBox();
			} else if (live.kind === 'empty') {
				// A confirmed deselection: the held target is stale.
				this.target = null;
				if (!this.passage && !this.tap) this.renderWorkingBox();
			}
		};
		this.registerDomEvent(activeDocument, 'mouseup', capture);
		this.registerDomEvent(activeDocument, 'keyup', capture);
		this.registerEvent(
			this.app.workspace.on('active-leaf-change', capture),
		);
	}

	private filePathForEditor(editor: Editor): string | null {
		for (const leaf of this.app.workspace.getLeavesOfType('markdown')) {
			if (
				leaf.view instanceof MarkdownView &&
				leaf.view.editor === editor
			) {
				return leaf.view.file?.path ?? null;
			}
		}
		return null;
	}

	private setStatus(text: string): void {
		this.statusEl.setText(text);
	}

	/** Run a lead action. An editor passed by a command wins; otherwise
	 * the live editors are re-read at click time, never just the cache. */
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
				filePath: this.filePathForEditor(editor),
			};
		} else {
			this.target = resolveTarget(this.scanLiveTarget(), this.target);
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

	private useSelection(): void {
		const live = this.scanLiveTarget();
		if (live.kind === 'found') {
			this.target = live.target;
			this.passage = null;
			this.tap = null;
			this.openDropdown = null;
			this.paraphraseResultsEl.empty();
			this.renderWorkingBox();
			this.setStatus('Selection captured.');
		} else if (live.kind === 'empty') {
			this.target = null;
			this.renderWorkingBox();
			this.setStatus('No text is selected in your note right now.');
		} else {
			this.setStatus('Open a note and select some text first.');
		}
	}

	// ---- paraphrase ----------------------------------------------------------

	private runParaphrase(): void {
		const target = this.target;
		if (!target) return;
		this.tap = null;
		this.openDropdown = null;
		if (shouldUsePassage(target.text, PARAPHRASES)) {
			this.runPassageParaphrase(1, target);
			return;
		}
		this.passage = null;
		this.renderWorkingBox();
		this.paraphraseResultsEl.empty();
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

	private anotherVersion(): void {
		if (!this.passage) {
			this.setStatus(
				'Paraphrase a passage first, then ask for another version.',
			);
			return;
		}
		this.runPassageParaphrase(
			this.passage.version + 1,
			this.passage.target,
		);
	}

	private applyParaphraseSwap(replacement: string): void {
		const target = this.target;
		if (!target) return;
		const match = findParaphraseMatch(target.text, PARAPHRASES);
		if (!match) return;
		if (!this.verifyTarget(target)) return;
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
			filePath: target.filePath,
		};
		editor.focus();
		this.paraphraseResultsEl.empty();
		this.renderWorkingBox();
		this.setStatus('Reworded. The new wording is selected.');
	}

	// ---- the working box -----------------------------------------------------
	//
	// One box holds whatever the paraphrase section is working on: the
	// captured text as plain text, the paraphrase preview as an inline
	// diff, or the Tap words rendering. Tapping a swapped word in either
	// rendering opens a dropdown of that word's alternatives, the same
	// pattern the Synonyms section uses; picking one updates every
	// occurrence of the word at once.

	private renderWorkingBox(): void {
		const box = this.workingBoxEl;
		box.empty();
		if (this.tap) {
			this.renderTapBox(box, this.tap);
			return;
		}
		if (this.passage) {
			this.renderPreviewBox(box, this.passage);
			return;
		}
		if (this.target) {
			box.createDiv({
				cls: 'reword-working-text',
				text: this.target.text,
			});
			return;
		}
		box.createDiv({
			cls: 'reword-note',
			text: 'Select text in your note, then press Use selection.',
		});
	}

	private renderPreviewBox(box: HTMLElement, state: PassageState): void {
		const { result } = state;
		for (const segment of result.segments) {
			if (segment.type === 'text') {
				box.createSpan({ text: segment.text });
				continue;
			}
			const swap = segment.swap;
			if (this.isDropdownOpen(result, swap)) {
				this.renderSwapDropdown(box, result, swap);
				continue;
			}
			const group = result.groups.get(swap.groupKey);
			const reverted = !group || group.choice < 0;
			if (reverted) {
				const original = box.createSpan({
					text: swap.original,
					cls: 'reword-reverted',
					attr: { title: 'Original wording. Tap to choose a swap.' },
				});
				original.addEventListener('click', () => {
					this.openSwapDropdown(result, swap);
				});
				continue;
			}
			const wrap = box.createSpan({ cls: 'reword-swap' });
			wrap.createSpan({ text: swap.original, cls: 'reword-original' });
			wrap.createSpan({ text: ' ' });
			const replacement = wrap.createSpan({
				text: currentReplacement(result, swap),
				cls: 'reword-replacement',
				attr: { title: 'Tap to choose from the alternatives.' },
			});
			replacement.addEventListener('click', () => {
				this.openSwapDropdown(result, swap);
			});
		}
	}

	private renderTapBox(box: HTMLElement, state: TapState): void {
		const { result } = state;
		for (const segment of result.segments) {
			if (segment.type === 'text') {
				box.createSpan({ text: segment.text });
				continue;
			}
			const swap = segment.swap;
			if (this.isDropdownOpen(result, swap)) {
				this.renderSwapDropdown(box, result, swap);
				continue;
			}
			const current = currentReplacement(result, swap);
			const word = box.createSpan({
				text: current,
				cls:
					current === swap.original
						? 'reword-tap-word'
						: 'reword-tap-word reword-tap-swapped',
				attr: { title: 'Tap to choose a replacement.' },
			});
			word.addEventListener('click', () => {
				this.openSwapDropdown(result, swap);
			});
		}
	}

	private isDropdownOpen(result: PassageResult, swap: PassageSwap): boolean {
		return (
			this.openDropdown !== null &&
			this.openDropdown.result === result &&
			this.openDropdown.swapId === swap.id
		);
	}

	private openSwapDropdown(result: PassageResult, swap: PassageSwap): void {
		this.openDropdown = { result, swapId: swap.id };
		this.renderWorkingBox();
	}

	private renderSwapDropdown(
		box: HTMLElement,
		result: PassageResult,
		swap: PassageSwap,
	): void {
		const select = box.createEl('select', {
			cls: 'dropdown reword-swap-select',
		});
		for (let i = 0; i < swap.options.length; i++) {
			select.createEl('option', {
				text: swap.options[i] ?? '',
				attr: { value: String(swap.optionIds[i] ?? -1) },
			});
		}
		select.createEl('option', {
			text: `${swap.original} (original)`,
			attr: { value: '-1' },
		});
		const group = result.groups.get(swap.groupKey);
		const choice = group?.choice ?? -1;
		select.value = swap.optionIds.includes(choice)
			? String(choice)
			: '-1';
		select.addEventListener('change', () => {
			setSwapChoice(result, swap.id, Number(select.value));
			this.openDropdown = null;
			this.renderWorkingBox();
		});
		select.addEventListener('blur', () => {
			if (this.openDropdown?.swapId === swap.id) {
				this.openDropdown = null;
				this.renderWorkingBox();
			}
		});
		window.setTimeout(() => select.focus(), 0);
	}

	// ---- whole-passage paraphrase ----------------------------------------------

	private runPassageParaphrase(
		version: number,
		target: CapturedTarget,
	): void {
		const result = paraphrasePassage(
			target.text,
			PARAPHRASES,
			BANK,
			version,
		);
		this.paraphraseResultsEl.empty();
		if (result.swapCount === 0) {
			this.passage = null;
			this.renderWorkingBox();
			this.paraphraseResultsEl.createDiv({
				cls: 'reword-note',
				text: 'Nothing in that passage has a library or word bank swap yet.',
			});
			return;
		}
		const state: PassageState = { result, version, target };
		this.passage = state;
		this.openDropdown = null;
		this.renderWorkingBox();
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-match-line',
			text: `Paraphrase preview, version ${version}`,
		});
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-note',
			text: 'Tap a green word to choose from its alternatives, or to put the original back.',
		});
		this.renderApplyActions(
			() => this.applyPassageResult(state),
			() => {
				this.passage = null;
				this.openDropdown = null;
				this.paraphraseResultsEl.empty();
				this.renderWorkingBox();
				this.setStatus('Paraphrase preview discarded.');
			},
		);
	}

	private renderApplyActions(
		onApply: () => void,
		onDiscard: () => void,
	): void {
		const actions = this.paraphraseResultsEl.createDiv({
			cls: 'reword-passage-actions',
		});
		const apply = actions.createEl('button', {
			text: 'Apply',
			cls: 'reword-small-button mod-cta',
		});
		apply.addEventListener('click', onApply);
		const discard = actions.createEl('button', {
			text: 'Discard',
			cls: 'reword-small-button',
		});
		discard.addEventListener('click', onDiscard);
	}

	private startTapWords(): void {
		this.target = resolveTarget(this.scanLiveTarget(), this.target);
		if (!this.target) {
			this.setStatus(
				'Select some text in your note first, then try again.',
			);
			return;
		}
		const result = paraphrasePassage(
			this.target.text,
			PARAPHRASES,
			BANK,
			1,
		);
		if (result.swapCount === 0) {
			this.setStatus('No swappable words in that text yet.');
			return;
		}
		clearChoices(result);
		this.passage = null;
		this.openDropdown = null;
		this.tap = { result, target: this.target };
		this.paraphraseResultsEl.empty();
		this.paraphraseResultsEl.createDiv({
			cls: 'reword-note',
			text: 'Tap a word in the box to choose its replacement.',
		});
		this.renderWorkingBox();
		this.renderApplyActions(
			() => {
				if (this.tap) this.applyPassageResult(this.tap);
			},
			() => {
				this.tap = null;
				this.openDropdown = null;
				this.paraphraseResultsEl.empty();
				this.renderWorkingBox();
				this.setStatus('Tap words closed. Nothing was written.');
			},
		);
	}

	// ---- apply safety -----------------------------------------------------------

	/**
	 * A captured target is only written over when the editor still shows
	 * the same file and the captured range still holds the captured
	 * text. On any mismatch nothing is written and the panel says so.
	 */
	private verifyTarget(target: CapturedTarget): boolean {
		let currentRangeText: string | null = null;
		try {
			currentRangeText = target.editor.getRange(
				target.from,
				target.to,
			);
		} catch {
			currentRangeText = null;
		}
		const check = checkApplyTarget({
			capturedFilePath: target.filePath,
			currentFilePath: this.filePathForEditor(target.editor),
			capturedText: target.text,
			currentRangeText: currentRangeText ?? '',
		});
		if (check.ok) return true;
		this.passage = null;
		this.tap = null;
		this.openDropdown = null;
		this.target = null;
		this.paraphraseResultsEl.empty();
		this.renderWorkingBox();
		this.setStatus(
			check.reason === 'file-changed'
				? 'That note has changed since the text was captured. Select the text again and retry. Nothing was written.'
				: 'That text has changed since it was captured. Select it again and retry. Nothing was written.',
		);
		return false;
	}

	private applyPassageResult(state: {
		result: PassageResult;
		target: CapturedTarget;
	}): void {
		if (!this.verifyTarget(state.target)) return;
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
			filePath: state.target.filePath,
		};
		this.passage = null;
		this.tap = null;
		this.openDropdown = null;
		this.paraphraseResultsEl.empty();
		this.renderWorkingBox();
		editor.focus();
		this.setStatus('Paraphrase applied.');
	}

	// ---- synonyms ------------------------------------------------------------

	private runSynonyms(): void {
		const target = this.target;
		this.synonymResultsEl.empty();
		if (!target) return;
		// The lookup acts on the normalized current selection: a single
		// word, punctuation stripped. Anything longer gets a plain
		// message, never a "no entry" report naming the whole string.
		const word = normalizeLookupWord(target.text);
		if (word === null) {
			const wordCount = target.text
				.trim()
				.split(/\s+/)
				.filter(Boolean).length;
			this.synonymResultsEl.createDiv({
				cls: 'reword-note',
				text:
					wordCount > 1
						? 'Synonyms works on one word at a time. Select a single word and try again.'
						: 'Select a word first, then try again.',
			});
			return;
		}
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
					this.applySynonymSwap(select.value, word);
				}
			});
		}
	}

	private applySynonymSwap(alternative: string, word: string): void {
		const target = this.target;
		if (!target) return;
		if (!this.verifyTarget(target)) return;
		const { editor } = target;
		// Replace only the word inside the captured range, so any
		// punctuation the selection carried (a trailing comma, quotes)
		// stays exactly where it was.
		const wordAt = target.text.indexOf(word);
		const startOffset = editor.posToOffset(target.from) + wordAt;
		const replacement = matchCase(word, alternative);
		editor.replaceRange(
			replacement,
			editor.offsetToPos(startOffset),
			editor.offsetToPos(startOffset + word.length),
		);
		editor.setCursor(
			editor.offsetToPos(startOffset + replacement.length),
		);
		this.target = null;
		editor.focus();
		this.synonymResultsEl.empty();
		this.renderWorkingBox();
		this.setStatus(`Swapped in "${replacement}".`);
	}

	// ---- import -----------------------------------------------------------------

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
		}
	}
}
