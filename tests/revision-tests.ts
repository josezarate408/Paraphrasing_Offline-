import { BANK } from '../src/data';
import { renderRevision, reviseText, REVISION_LEVELS } from '../src/core/revision';
import { filterTemplates, readTemplates } from '../src/core/templates';

export function runRevisionTests(
	check: (name: string, condition: boolean, detail?: string) => void,
	eq: (name: string, actual: unknown, expected: unknown) => void,
): void {
	const options = (text: string, locked = '') => reviseText(text, BANK, locked);
	const outputs = (text: string, locked = '') => options(text, locked).map((option) => option.text);
	const unchanged = (name: string, text: string) => eq(name, outputs(text), [text, text, text]);

	const clear = 'The workshop begins after lunch.';
	unchanged('revision leaves a clear sentence alone', clear);
	eq('revision generates exactly three labeled options', options(clear).map((option) => option.level), REVISION_LEVELS);
	eq('revision corrects basic spelling, agreement and punctuation', options('We has recieved the report .')[0]?.text, 'We have received the report.');
	eq('revision fixes a verb after did and preserves negation', options('We did not went to the workshop.')[0]?.text, 'We did not go to the workshop.');
	eq('light revision corrects punctuation after an introductory phrase', options('For example we kept the draft.')[0]?.text, 'For example, we kept the draft.');
	unchanged('revision preserves a Markdown references section', '## References\n\nWe has teh archival title.');
	unchanged('revision preserves the scope of a question', 'Although we had time, we missed it?');
	eq('light grammar fix is high confidence', options('We has the files.')[0]?.confidence, 'High');
	unchanged('valid subjunctive or past-tense phrasing is preserved', 'I was uncertain. If I were there, I would wait.');

	eq('revision can combine short sentences without changing the transition', outputs('We prepared the draft. However, we needed feedback.'), [
		'We prepared the draft. However, we needed feedback.',
		'We prepared the draft. However, we needed feedback.',
		'We prepared the draft; however, we needed feedback.',
	]);
	eq('revision restructures a long sentence', options('We completed the first review with the time and materials available; nevertheless, we needed another meeting before we could circulate the findings.')[1]?.text,
		'We completed the first review with the time and materials available. Nevertheless, we needed another meeting before we could circulate the findings.');
	eq('revision removes repeated articles from a paragraph', options('The the first draft was ready. We reviewed the the draft.')[0]?.text,
		'The first draft was ready. We reviewed the draft.');
	eq('revision distinguishes the levels by structure', outputs('We has reviewed teh report; however, we still need feedback. Although we faced delays, we submitted the draft.'), [
		'We have reviewed the report; however, we still need feedback. Although we faced delays, we submitted the draft.',
		'We have reviewed the report. However, we still need feedback. Although we faced delays, we submitted the draft.',
		'We have reviewed the report. However, we still need feedback. We submitted the draft, although we faced delays.',
	]);

	const paragraphs = '## Methods\r\n\r\nIn order to test the setup, we secured the sensor.\r\n\r\nThe draft was reviewed by us.\r\n';
	eq('revision preserves paragraphs, headings and line endings', options(paragraphs)[2]?.text,
		'## Methods\r\n\r\nTo test the setup, we secured the sensor.\r\n\r\nWe reviewed the draft.\r\n');
	const citation = 'We has cited Smith and Jones (2024, p. 12) and [@garcia2021].';
	eq('revision fixes surrounding prose and preserves names and citations', options(citation)[0]?.text,
		'We have cited Smith and Jones (2024, p. 12) and [@garcia2021].');
	unchanged('revision preserves quotations and marked book titles', 'The author wrote “We has teh answer.” in *The the Report*. She called it \'a a surprise\'.');
	unchanged('revision preserves dates, numbers, statistics, variables and abbreviations', 'On May 12, 2021, 3.5% of 2,000 samples met the WHO threshold for x_1.');
	unchanged('revision preserves technical content, links and DOIs', 'The study measured the hazard ratio with RT-qPCR. See https://example.org/test or doi:10.1000/182.');
	unchanged('revision preserves cautious language', 'Although we might see an effect, we could still be uncertain. The findings may suggest that the effect is small.');
	unchanged('revision preserves names and headings even when they look like errors', 'Results and Discussion\nDr. Smith spoke about the The The album.\n\n# We has the report');
	unchanged('revision preserves an unclosed Markdown code fence', '~~~text\nWe has teh report.\nThe the code is valid.');
	unchanged('revision leaves unsafe restructuring unchanged', 'Although they interviewed us, we retained the records.');
	check('unsafe substantial change falls back to the moderate result', options('Although they interviewed us, we retained the records.')[2]?.fallback === true);
	eq('user locks protect punctuation and phrases case-insensitively', options('We has the case records and teh extract.', 'we has\nteh extract')[2]?.text,
		'We has the case records and teh extract.');
	eq('user lock can cover a matched restructuring span', options('The draft was reviewed by us.', 'reviewed by us')[2]?.text,
		'The draft was reviewed by us.');
	eq('revision preserves clear wording when a dictionary has many alternatives', options('Careful clinicians use different treatments for different patients.')[2]?.text,
		'Careful clinicians use different treatments for different patients.');

	const variation = 'Although I felt nervous, I asked for help.';
	const versions = reviseText(variation, BANK, '', { Substantial: 1 });
	eq('another substantial version alters only that level', versions.map((item) => item.text), [
		variation, variation, 'I felt nervous. However, I asked for help.',
	]);
	eq('another version is deterministic', versions, reviseText(variation, BANK, '', { Substantial: 1 }));
	eq('tracked changes retain original text and reconstruct the output', renderRevision(variation, versions[2]?.edits ?? []), versions[2]?.text);
	eq('clearing tracked changes restores the exact original', renderRevision(variation, []), variation);

	const content = '## Reflection\n\nI has a draft.  \n';
	const source = JSON.stringify({ phrases: ['other local data'], templates: { Reflection: [{ title: 'Opener', text: content }] } });
	const templates = readTemplates(source);
	eq('categorized user template retains its original wording and category', templates, [{ category: 'Reflection', title: 'Opener', text: content }]);
	eq('template search matches category and body', filterTemplates(templates, 'reflection draft'), templates);
	eq('template search leaves content untouched', filterTemplates(templates, 'inexistent'), []);
	eq('array user templates retain category and alternate field names', readTemplates(JSON.stringify({
		templates: [{ name: 'Opener', content, category: 'Reflection' }],
	})), templates);
	eq('a template can be passed as input without mutating stored wording', options(templates[0]?.text ?? '')[0]?.text, '## Reflection\n\nI have a draft.  \n');
	eq('template source still matches original after paraphrasing', readTemplates(source)[0]?.text, content);

	const originalFetch = global.fetch;
	try {
		global.fetch = () => { throw new Error('Network is unavailable'); };
		eq('the revision pipeline runs without network access', outputs(variation)[2], 'I asked for help, although I felt nervous.');
	} finally {
		global.fetch = originalFetch;
	}
}
