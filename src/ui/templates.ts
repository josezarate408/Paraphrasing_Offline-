import { normalizePath } from 'obsidian';
import type RewordPlugin from '../main';
import { filterTemplates, readTemplates } from '../core/templates';
import type { WritingTemplate } from '../core/templates';

export async function loadTemplateBrowser(
	container: HTMLElement,
	plugin: RewordPlugin,
	insert: (text: string) => void,
	useAsInput: (text: string) => void,
): Promise<void> {
	const section = container.createDiv({ cls: 'reword-section' });
	section.createEl('h4', { text: 'Templates' });
	const results = section.createDiv();
	const adapter = plugin.app.vault.adapter;
	const directory = plugin.manifest.dir ?? `${plugin.app.vault.configDir}/plugins/${plugin.manifest.id}`;
	let templates: WritingTemplate[];
	try {
		const path = normalizePath(`${directory}/custom.json`);
		templates = await adapter.exists(path) ? readTemplates(await adapter.read(path)) : [];
	} catch {
		results.createDiv({ cls: 'reword-note', text: 'Could not read templates from custom.json.' });
		return;
	}
	if (templates.length === 0) {
		results.createDiv({ cls: 'reword-note', text: 'Add a custom.json with templates to the plugin folder to display them here.' });
		return;
	}

	const search = section.createEl('input', {
		cls: 'reword-search-input',
		attr: { type: 'search', placeholder: 'Search templates', 'aria-label': 'Search templates' },
	});
	section.appendChild(results);
	const render = () => {
		results.empty();
		const matches = filterTemplates(templates, search.value);
		if (!matches.length) results.createDiv({ cls: 'reword-note', text: 'No matching templates.' });
		const categories = new Map<string, HTMLElement>();
		for (const template of matches) {
			let group = categories.get(template.category);
			if (!group) {
				group = results.createDiv();
				group.createEl('h5', { text: template.category });
				categories.set(template.category, group);
			}
			const detail = group.createEl('details', { cls: 'reword-result-card' });
			detail.createEl('summary', { text: template.title });
			detail.createDiv({ cls: 'reword-passage-preview', text: template.text });
			const actions = detail.createDiv({ cls: 'reword-passage-actions' });
			const add = actions.createEl('button', { text: 'Insert into note' });
			add.addEventListener('click', () => insert(template.text));
			const use = actions.createEl('button', { text: 'Use as paraphrase input' });
			use.addEventListener('click', () => useAsInput(template.text));
		}
	};
	search.addEventListener('input', render);
	render();
}
