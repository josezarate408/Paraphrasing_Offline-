export interface WritingTemplate {
	category: string;
	title: string;
	text: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
	return value && typeof value === 'object' && !Array.isArray(value)
		? value as Record<string, unknown>
		: null;
}

/** Read templates from custom.json without modifying or migrating the file. */
export function readTemplates(source: string): WritingTemplate[] {
	const data = asRecord(JSON.parse(source));
	const raw = data?.templates;
	const output: WritingTemplate[] = [];
	const add = (item: unknown, category?: string) => {
		const entry = asRecord(item);
		const text = entry?.text ?? entry?.content ?? (typeof item === 'string' ? item : undefined);
		if (typeof text !== 'string' || !text.trim()) return;
		const title = entry?.title ?? entry?.name;
		output.push({
			category: category ?? (typeof entry?.category === 'string' ? entry.category : 'Uncategorized'),
			title: typeof title === 'string' && title.trim() ? title : (text.trim().split(/\r?\n/)[0] ?? '').slice(0, 100),
			text,
		});
	};
	if (Array.isArray(raw)) {
		for (const item of raw) add(item);
	} else {
		for (const [category, items] of Object.entries(asRecord(raw) ?? {})) {
			if (Array.isArray(items)) for (const item of items) add(item, category);
		}
	}
	return output;
}

export function filterTemplates(templates: WritingTemplate[], query: string): WritingTemplate[] {
	const terms = query.trim().toLowerCase().split(/\s+/);
	return templates.filter(({ category, title, text }) => {
		const searchable = `${category}\n${title}\n${text}`.toLowerCase();
		return terms.every((term) => searchable.includes(term));
	});
}
