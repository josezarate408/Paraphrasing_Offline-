# Reword

An Obsidian panel for rewording academic writing without leaving your note. Everything runs on your device.

## The panel

The panel is titled **Academic Writing** and opens in the right sidebar. It carries three tools and nothing else.

**Paraphrase.** Select text in your note and press **Use selection** to load it into the working box, then **Paraphrase**. A short selection is matched against the bundled library (204 academic phrases, each with at least three rewordings); pick a rewording and it replaces just the matched phrase, keeping your own names, terms, and findings in place. Select a full sentence or more, or any longer selection the library does not cover, and the whole passage is reworked at once: library phrases and word bank swaps throughout, shown in the box as an inline preview with each original struck through and its replacement in green. Tap a swapped word and a dropdown lists its alternatives, plus the original word; picking one updates that word everywhere it appears in the passage. **Another version** regenerates the passage with different choices, and **Apply** writes the result back over the selection. Before anything is written, the panel checks the note still holds the captured text; if it changed, nothing is written and the panel says so. Words the bank does not cover stay exactly as written.

**Tap words.** Press **Tap words** and the box shows your text with each swappable word tappable. Tap a word, choose from its dropdown, and build the rewording word by word; **Apply** writes the passage when you are done.

**Synonyms.** Select a word and press **Synonyms for selection**. The word bank (1,519 headwords, 7,881 alternatives, covering academic writing first and general writing alongside it) lists every alternative for that word in a dropdown, with register and usage notes where they matter. If the selected word is itself a listed alternative, the panel shows the headwords it belongs to. Picking an alternative swaps it into the text, leaving any punctuation around the word untouched.

**Import your writing.** One button imports your own documents (TXT, MD, and DOCX) with the file picker or by dropping files onto the panel. Imported text is stored in the plugin's data on this device. PDF is not yet supported, and the panel says so when a PDF is offered rather than pretending.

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
