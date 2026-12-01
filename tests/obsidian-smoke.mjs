import assert from 'node:assert/strict';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';

// Point this script at an isolated Obsidian instance and a disposable fixture vault.
const [vaultArgument, port = '9337'] = process.argv.slice(2);
assert(vaultArgument && /^\d+$/.test(port) && Number(port) > 1024 && Number(port) <= 65535,
	'Usage: node tests/obsidian-smoke.mjs /path/to/disposable-fixture-vault [local-debug-port]');
const vault = await realpath(vaultArgument);
assert.equal(await readFile(join(vault, '.reword-smoke-fixture'), 'utf8'), 'Disposable Reword test vault\n');
const templatePath = join(vault, '.obsidian', 'plugins', 'reword', 'custom.json');
const originalTemplateFile = await readFile(templatePath, 'utf8');
const templateText = JSON.parse(originalTemplateFile).templates.Reflection[0].text;
const targets = await fetch(`http://127.0.0.1:${port}/json/list`).then((response) => response.json());
const page = targets.find((target) => target.url === 'app://obsidian.md/index.html');
assert(page, 'Obsidian note window');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((resolve, reject) => {
	ws.addEventListener('open', resolve, { once: true });
	ws.addEventListener('error', reject, { once: true });
});
let id = 0;
function command(method, params = {}) {
	const call = ++id;
	return new Promise((resolve, reject) => {
		const listener = ({ data }) => {
			const message = JSON.parse(data);
			if (message.id !== call) return;
			ws.removeEventListener('message', listener);
			message.error ? reject(new Error(JSON.stringify(message.error))) : resolve(message.result);
		};
		ws.addEventListener('message', listener);
		ws.send(JSON.stringify({ id: call, method, params }));
	});
}
async function evaluate(expression) {
	const outcome = await command('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
	if (outcome.exceptionDetails) throw Error(outcome.exceptionDetails.exception?.description ?? JSON.stringify(outcome.exceptionDetails));
	return outcome.result.value;
}
try {
	await command('Network.enable');
	await command('Network.emulateNetworkConditions', { offline: true, latency: 0, downloadThroughput: 0, uploadThroughput: 0 });
	console.log(await evaluate(`(async () => {
		const check = (value, label) => { if (!value) throw new Error(label); };
		const wait = async (predicate) => {
			for (let attempt = 0; attempt < 40; attempt++) {
				const result = predicate();
				if (result) return result;
				await new Promise((resolve) => setTimeout(resolve, 75));
			}
			throw new Error('Timed out waiting for Obsidian UI');
		};
		check(app.vault.adapter.getBasePath() === ${JSON.stringify(vault)}, 'The open vault must match the disposable fixture');
		await app.plugins.setEnable(true);
		await app.plugins.disablePlugin('reword');
		await app.plugins.loadManifests();
		await app.plugins.enablePlugin('reword');
		check(app.plugins.plugins.reword?.manifest.version === '1.5.0', 'Production plugin 1.5.0 loaded');
		const file = app.vault.getAbstractFileByPath('Smoke test.md');
		const leaf = app.workspace.getLeaf(false);
		await leaf.openFile(file);
		const editor = leaf.view.editor;
		const original = 'We has reviewed teh report; however, we still need feedback. Although we faced delays, we submitted the draft.';
		const full = original + '\\n';
		editor.setValue(full);
		editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: original.length });
		app.commands.executeCommandById('reword:open-panel');
		const panel = await wait(() => document.querySelector('.reword-panel'));
		const button = (label, root = panel) => {
			const result = [...root.querySelectorAll('button')].find((button) => button.textContent === label);
			check(result, 'Button ' + label + ' exists');
			return result;
		};
		const press = (label, root = panel) => button(label, root).click();
		const cards = () => [...panel.querySelectorAll('.reword-results .reword-result-card')];
		const clean = (card) => card.querySelector('.reword-passage-preview').textContent;
		const type = (element, value) => {
			element.value = value;
			element.dispatchEvent(new Event('input', { bubbles: true }));
		};

		press('Use selection');
		press('Paraphrase');
		check(cards().length === 3, 'Exactly three cards for a note selection');
		const [light, moderate, strong] = cards().map(clean);
		check(light === 'We have reviewed the report; however, we still need feedback. Although we faced delays, we submitted the draft.', 'Light correction');
		check(moderate.includes('report. However,'), 'Moderate restructuring');
		check(strong.includes('We submitted the draft, although'), 'Substantial restructuring');
		check(cards()[0].querySelectorAll('del').length === 2 && cards()[0].querySelectorAll('ins').length === 2, 'Tracked changes mark exact edits');
		press('Reject', cards()[0]);
		check(clean(cards()[0]) === original, 'Reject restores original in preview');
		press('Accept', cards()[0]);
		check(clean(cards()[0]) === light, 'Accept restores the candidate in preview');
		panel.querySelector('.reword-alternate-row select').value = 'Substantial';
		press('Another version');
		check(clean(cards()[0]) === light && clean(cards()[2]) !== strong, 'Another version varies only selected level');
		press('Apply to note', cards()[1]);
		check(editor.getValue() === moderate + '\\n', 'Apply replaces selected text in the real note');
		press('Restore original', cards()[1]);
		check(editor.getValue() === full, 'Restore returns the original note wording');
		editor.replaceRange('X', { line: 0, ch: 0 }, { line: 0, ch: 1 });
		press('Apply to note', cards()[0]);
		check(editor.getValue() === 'X' + full.slice(1), 'Stale preview cannot overwrite edited note');
		check(cards().length === 3, 'A stale target leaves copyable previews visible');

		const templateText = ${JSON.stringify(templateText)};
		const search = await wait(() => panel.querySelector('input[aria-label="Search templates"]'));
		type(search, 'invented template name');
		check(panel.textContent.includes('No matching templates.'), 'Search excludes unrelated templates');
		type(search, 'reflective opener');
		check(panel.textContent.includes('Reflective opener'), 'Search finds the preserved custom template');
		editor.setValue('');
		editor.setCursor({ line: 0, ch: 0 });
		press('Insert into note');
		check(editor.getValue() === templateText, 'Template inserted verbatim with trailing whitespace');
		press('Use as paraphrase input');
		check(panel.querySelector('textarea[aria-label="Text to paraphrase"]').value === templateText, 'Explicit template action populates paraphrase input');
		press('Paraphrase');
		check(cards().length === 3 && clean(cards()[2]).includes('I asked for help, although'), 'Template text passes through the revision engine');
		check(editor.getValue() === templateText, 'Browsing and previewing do not modify the template in the note');

		const input = panel.querySelector('textarea[aria-label="Text to paraphrase"]');
		type(input, 'We has recieved the update.');
		type(panel.querySelector('label textarea'), 'we has');
		press('Paraphrase');
		check(clean(cards()[0]) === 'We has received the update.', 'Protected phrase is kept in pasted input');
		editor.setValue('');
		editor.setCursor({ line: 0, ch: 0 });
		press('Apply to note', cards()[0]);
		check(editor.getValue() === 'We has received the update.', 'Pasted draft can be inserted at the note cursor');

		editor.setValue('help');
		editor.setSelection({ line: 0, ch: 0 }, { line: 0, ch: 4 });
		press('Synonyms for selection');
		const synonyms = panel.querySelector('.reword-synonym-select');
		check(synonyms && [...synonyms.options].some((option) => option.value === 'assist'), 'Manual Synonyms still offers alternatives');
		press('Tap words');
		const word = panel.querySelector('.reword-tap-word');
		check(word?.textContent === 'help', 'Tap words starts with the original');
		word.click();
		const swap = panel.querySelector('.reword-swap-select');
		swap.value = [...swap.options].find((option) => option.textContent === 'assist').value;
		swap.dispatchEvent(new Event('change', { bubbles: true }));
		press('Apply');
		check(editor.getValue() === 'assist', 'Manual Tap words can still apply a picked alternative');
		return 'Obsidian smoke test passed with renderer network disabled';
	})()`));
	assert.equal(await readFile(templatePath, 'utf8'), originalTemplateFile);
	console.log('custom.json was preserved');
} finally {
	ws.close();
}
