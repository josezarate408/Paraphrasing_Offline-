# Reword

An Obsidian panel for rewording academic writing without leaving your note.

Select a sentence in your draft, reword it from a built-in library of academic phrases, swap a word for a better synonym, or pull a passage out of your own imported documents and drop it into the text with its source named. Everything runs on your device.

## The four tools

**Paraphrase.** Select text in the editor and press **Paraphrase selection**. A short selection is matched against the bundled library (204 academic phrases, each with at least three rewordings); pick a rewording and it replaces just the matched phrase, keeping your own names, terms, and findings in place. Select a full sentence or more and the whole passage is reworked at once: library phrases and word bank swaps throughout, shown in the panel as an inline preview with each original struck through and its replacement in green. Click a swapped word to cycle its alternatives, or restore the original; **Another version** regenerates the passage with different choices, and **Apply** writes the result back over the selection. Words the bank does not cover stay exactly as written. If a short selection is not in the library yet, the panel says so plainly.

**Synonyms.** Select a word and press **Synonyms for selection**. The word bank (1,198 headwords, 6,213 alternatives, covering academic writing first and general writing alongside it) lists every alternative for that word, with register and usage notes where they matter. If the selected word is itself a listed alternative, the panel shows the headwords it belongs to. Picking an alternative swaps it into the text.

**Import your writing.** Import your own documents (TXT, MD, and DOCX) with the file picker or by dropping files onto the panel. Documents are grouped into named libraries you create, and their text is stored in the plugin's data on this device, split into paragraph-sized passages. PDF is not yet supported, and the panel says so at the import control rather than pretending.

**Search and insert.** Type in the search box and matching passages from your imported documents appear as you type, each labeled with its source document. **Insert** puts the passage into the active note at the cursor with the source named, so attribution travels with the text.

## Placement

The panel opens in the right sidebar by default. Use the toggle at the top of the panel, or **Settings → Reword → Panel placement**, to move it to a bottom split instead. The choice is remembered across restarts.

## Commands

- **Reword: Open panel**
- **Reword: Paraphrase selection**
- **Reword: Synonyms for selection**

## Privacy

Reword works fully offline. It makes no network requests, collects no telemetry, and sends nothing anywhere. Imported documents and the passages drawn from them stay in the plugin's data file on your device.

## Installation

From the Obsidian community plugin browser, search for "Reword" and install. For a manual install, download `main.js`, `manifest.json`, and `styles.css` from the latest GitHub release and place them in `<your vault>/.obsidian/plugins/reword/`, then enable Reword under **Settings → Community plugins**.
