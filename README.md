# Reword

An Obsidian panel for rewording academic writing without leaving your note. Everything runs on your device.

## The panel

The panel is titled **Academic Writing** and opens in the right sidebar.

**Paraphrase.** Type or paste text into the panel, or select text in a note and press **Use selection**. Press **Paraphrase** to review Light, Moderate, and Substantial options. The offline rules favor grammar and punctuation corrections, repetition removal, and sentence restructuring. Clear text may appear unchanged, and Substantial uses the Moderate wording when no additional structural edit passes the rules. Enter sensitive terms in **Do not change**, separated by commas or new lines.

Each option has clean text, a tracked-changes preview, and an explanation of its confidence. **Accept** and **Reject** update the preview. **Apply to note** writes the option into the captured selection, or inserts pasted text at the current note cursor when no text is selected. **Restore original** restores the preview or the applied wording. If the note has changed at the captured range, the panel asks you to select the text again before writing. Choose a **Strength** and press **Another version** to try a different candidate at that level when one is available.

**Tap words.** Press **Tap words** and the box shows your text with each swappable word tappable. Tap a word, choose from its dropdown, and build the rewording word by word; **Apply** writes the passage when you are done.

**Synonyms.** Select a word and press **Synonyms for selection**. The word bank (1,519 headwords, 7,881 alternatives, covering academic writing first and general writing alongside it) lists every alternative for that word in a dropdown, with register and usage notes where they matter. If the selected word is itself a listed alternative, the panel shows the headwords it belongs to. Picking an alternative swaps it into the text, leaving any punctuation around the word untouched.

**Import your writing.** One button imports your own documents (TXT, MD, and DOCX) with the file picker or by dropping files onto the panel. Imported text is stored in the plugin's data on this device. PDF is not yet supported, and the panel says so when a PDF is offered rather than pretending.

**Templates.** The template browser reads `custom.json` in the Reword plugin folder. Search by category, title, or body. Choose **Insert into note** to insert the exact text at the editor cursor or replace the selection. Choose **Use as paraphrase input** to load the template into the panel for a separate review.

The browser accepts a `templates` array of entries with `category`, `title`, and `text`, or a `templates` object keyed by category. An entry can use `name` for its title and `content` for its body. A categorized file can use this format.

```json
{
  "templates": {
    "Reflection": [
      {
        "title": "Opening",
        "text": "## Reflection\n\nDescribe the situation in your own words.\n"
      }
    ]
  }
}
```

Keep your own `custom.json` and `data.json` when updating the plugin. Reword reads `custom.json` and leaves its contents intact. Reopen the panel after changing the file.

## Placement

The panel opens in the right sidebar by default. Use the toggle at the top of the panel, or **Settings → Reword → Panel placement**, to move it to a bottom split instead. The choice is remembered across restarts.

## Commands

- **Reword: Open panel**
- **Reword: Paraphrase selection**
- **Reword: Synonyms for selection**

## Privacy

Reword works fully offline. It makes no network requests, collects no telemetry, and sends nothing anywhere. Imported documents stay in the plugin's data file on your device.

## Installation

From the Obsidian community plugin browser, search for "Reword" and install. For a manual install, download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release and place them in `<your vault>/.obsidian/plugins/reword/`, then enable Reword under **Settings → Community plugins**.

## Development tests

Run `npm ci`, `npm test`, `npm run lint`, and `npm run build`. The unit suite runs locally in Node.

The desktop smoke test requires a disposable vault and a separate Obsidian instance with its debugging port bound to loopback. Install the production build in that vault and add a note named `Smoke test.md` and a file at the vault root named `.reword-smoke-fixture` containing `Disposable Reword test vault` followed by a new line. In the plugin folder, add a test `custom.json` with the category `Reflection`, title `Reflective opener`, and a body containing `Although I felt nervous, I asked for help.`. Run `node tests/obsidian-smoke.mjs /path/to/disposable-vault 9337` with Node 24. The integration test disables networking in the Obsidian window, edits the test note, and verifies that template actions leave `custom.json` intact.
