import {
	App,
	PluginSettingTab,
	Setting,
	SettingDefinitionItem,
} from 'obsidian';
import type RewordPlugin from './main';
import { BANK, PARAPHRASES } from './data';
import type { PanelPlacement } from './core/types';

const PLACEMENT_DESC =
	'Where the panel opens. You can also switch it from the toggle at the top of the panel.';
const HEADWORD_COUNT = new Set(
	BANK.map((entry) => entry.headword.toLowerCase()),
).size;
const CONTENT_DESC = `Paraphrase library: ${PARAPHRASES.length} phrases. Word bank: ${HEADWORD_COUNT} headwords. Everything runs on this device; nothing is sent anywhere.`;

export class RewordSettingTab extends PluginSettingTab {
	plugin: RewordPlugin;

	constructor(app: App, plugin: RewordPlugin) {
		super(app, plugin);
		this.plugin = plugin;
	}

	getSettingDefinitions(): SettingDefinitionItem[] {
		return [
			{
				name: 'Panel placement',
				desc: PLACEMENT_DESC,
				control: {
					type: 'dropdown',
					key: 'placement',
					options: {
						right: 'Right sidebar',
						bottom: 'Bottom split',
					},
				},
			},
			{
				name: 'Bundled content',
				desc: CONTENT_DESC,
			},
		];
	}

	getControlValue(key: string): unknown {
		if (key === 'placement') return this.plugin.data.placement;
		return undefined;
	}

	async setControlValue(key: string, value: unknown): Promise<void> {
		if (key === 'placement' && typeof value === 'string') {
			await this.plugin.setPlacement(value as PanelPlacement);
		}
	}

	// Classic rendering, kept for Obsidian versions older than 1.13.
	display(): void {
		const { containerEl } = this;
		containerEl.empty();

		new Setting(containerEl)
			.setName('Panel placement')
			.setDesc(PLACEMENT_DESC)
			.addDropdown((dropdown) =>
				dropdown
					.addOption('right', 'Right sidebar')
					.addOption('bottom', 'Bottom split')
					.setValue(this.plugin.data.placement)
					.onChange(async (value) => {
						await this.plugin.setPlacement(
							value as PanelPlacement,
						);
					}),
			);

		new Setting(containerEl)
			.setName('Bundled content')
			.setDesc(CONTENT_DESC);
	}
}
