import { Editor, Plugin, WorkspaceLeaf } from 'obsidian';
import { RewordSettingTab } from './settings';
import { RewordView, VIEW_TYPE } from './ui/view';
import { DEFAULT_DATA } from './core/types';
import type { PanelPlacement, RewordData } from './core/types';

export default class RewordPlugin extends Plugin {
	data: RewordData = { ...DEFAULT_DATA };

	async onload(): Promise<void> {
		await this.loadPluginData();

		this.registerView(
			VIEW_TYPE,
			(leaf) => new RewordView(leaf, this),
		);

		this.addRibbonIcon('replace', 'Reword panel', () => {
			void this.activateView();
		});

		this.addCommand({
			id: 'open-panel',
			name: 'Open panel',
			callback: () => {
				void this.activateView();
			},
		});

		this.addCommand({
			id: 'paraphrase-selection',
			name: 'Paraphrase selection',
			editorCallback: (editor) => {
				void this.runFromCommand('paraphrase', editor);
			},
		});

		this.addCommand({
			id: 'synonyms-selection',
			name: 'Synonyms for selection',
			editorCallback: (editor) => {
				void this.runFromCommand('synonyms', editor);
			},
		});

		this.addSettingTab(new RewordSettingTab(this.app, this));
	}

	onunload(): void {}

	async loadPluginData(): Promise<void> {
		const stored = (await this.loadData()) as Partial<RewordData> | null;
		this.data = {
			...stored,
			protectedPhrases: typeof stored?.protectedPhrases === 'string' ? stored.protectedPhrases : '',
			placement: stored?.placement ?? DEFAULT_DATA.placement,
			libraries: stored?.libraries ?? [],
			activeLibraryId: stored?.activeLibraryId ?? null,
		};
	}

	async savePluginData(): Promise<void> {
		await this.saveData(this.data);
	}

	async activateView(): Promise<RewordView | null> {
		const existing = this.app.workspace.getLeavesOfType(VIEW_TYPE);
		const first = existing[0];
		if (first) {
			await this.app.workspace.revealLeaf(first);
			return first.view instanceof RewordView ? first.view : null;
		}
		let leaf: WorkspaceLeaf | null;
		if (this.data.placement === 'bottom') {
			leaf = this.app.workspace.getLeaf('split', 'horizontal');
		} else {
			leaf = this.app.workspace.getRightLeaf(false);
		}
		if (!leaf) leaf = this.app.workspace.getLeaf('tab');
		await leaf.setViewState({ type: VIEW_TYPE, active: true });
		await this.app.workspace.revealLeaf(leaf);
		return leaf.view instanceof RewordView ? leaf.view : null;
	}

	async setPlacement(placement: PanelPlacement): Promise<void> {
		this.data.placement = placement;
		await this.savePluginData();
		const leaves = this.app.workspace.getLeavesOfType(VIEW_TYPE);
		if (leaves.length > 0) {
			for (const leaf of leaves) leaf.detach();
			await this.activateView();
		}
	}

	private async runFromCommand(
		kind: 'paraphrase' | 'synonyms',
		editor: Editor,
	): Promise<void> {
		const view = await this.activateView();
		view?.runLeadAction(kind, editor);
	}
}
