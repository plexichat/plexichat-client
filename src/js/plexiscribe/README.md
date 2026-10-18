# PlexiScribe

PlexiScribe is the rich-text document editor module for PlexiChat. It provides
a full-featured word-processor experience with block-based editing, real-time
collaboration via operational transforms, inline mark tracking, and export to
multiple formats.

## Overview

The editor is built on a block-level document model where each block has a
stable ID, a type (paragraph, heading, code block, image, table, etc.), text
content, block-level styles, and inline marks (bold, italic, links, notes). A
block-level OT engine (`ot.js`) ensures convergence for concurrent edits
across collaborators.

## Architecture

The module is organized as a set of pure-logic files (DOM-free, unit-testable)
and UI integration files (DOM, event wiring, persistence). The manager
(`plexiscribe.js`, not in this directory) instantiates the sub-modules via a
shared `ctx` context that resolves cross-module dependencies lazily.

```
plexiscribe/
├── editor.js          Core block editor (createEditor, getContent, setContent)
├── ot.js              Block-level operational transform + mark resolution
├── document.js        Serialization (XML/JSON), sanitization, Plexiscribe format
├── format.js          Selection-based formatting (replaces execCommand)
├── annotations.js     Comments, tracked changes, header/footer
├── toolbar.js         Ribbon UI (Home/Insert/Layout/Review/References tabs)
├── modal-ui.js        Modal lifecycle, page setup, zoom
├── collaboration.js   WebSocket collaboration (insert/delete/replace ops)
├── export.js          HTML, Markdown, and plain-text export
├── export-sanitize.js Strip active content before export/print
├── import.js          HTML, Markdown, and plain-text import
├── findreplace.js     Find & Replace bar
├── notes.js           Footnote/endnote model and rendering
├── notes-ui.js        Footnote/endnote UI, table context menu
├── track.js           Character-level diff and <ins>/<del> markers
├── history-ui.js      Revision history panel
├── home-commands.js   Home-tab actions (case, spacing, painter)
├── persist.js         Snapshot persistence to PlexiAPI
├── proofing.js        Word count, page estimation, page dimensions
├── spellcheck.js      Built-in spellchecker (Levenshtein suggestions)
├── thesaurus.js       Offline synonym lookup
├── case.js            Case-conversion helpers (sentence, title, toggle)
├── styles.js          Font catalog, paragraph styles, page sizes
├── symbols.js         Special-character palette
├── equations.js       Math expression builder and renderer
├── toc.js             Table-of-contents extraction and rendering
├── merge.js           Mail-merge (CSV/JSON data source, {{Field}} tokens)
├── dialogs.js         Dialog modals (find/replace, insert table/image/link)
└── notes.js           Note mark model, renumbering, section rendering
```

## Key files

| File | Purpose |
|------|---------|
| `editor.js` | Creates the contentEditable block editor; maps DOM to/from the block model |
| `ot.js` | Block-level OT: text ops (retain/insert/delete), structural ops, inline marks |
| `document.js` | Serializes the document to XML/JSON and the Plexiscribe format; sanitizes imports |
| `format.js` | Selection/Range-based formatting helpers that replace `document.execCommand` |
| `annotations.js` | Comments, tracked changes (snapshot/diff/accept/reject), header/footer |
| `toolbar.js` | Builds the ribbon toolbar DOM and wires all toolbar actions |
| `collaboration.js` | WebSocket-based real-time collaboration (broadcast/apply remote ops) |
| `track.js` | Character-level LCS diff, `<ins>/<del>` rendering, accept/reject |
| `notes.js` | Footnote/endnote mark model, renumbering logic, section HTML |
| `spellcheck.js` | Built-in dictionary, tokenization, Levenshtein suggestion engine |
| `export.js` | Exports a document to HTML, Markdown, or plain text |

## Usage examples

### Create an editor

```js
import { createEditor } from './editor.js';

const editor = createEditor(containerElement, {
  blocks: [{ id: 'b1', type: 'heading1', content: 'Title', styles: {} }],
  readOnly: false,
});

// Read content
const doc = editor.getContent(); // { blocks: [...] }

// Write content
editor.setContent({ blocks: [{ id: 'b2', type: 'paragraph', content: 'Hello' }] });
```

### Apply formatting

```js
import { toggleInlineElement, setBlockAlign, formatBlock } from './format.js';

toggleInlineElement('bold');          // Toggle bold on selection
setBlockAlign('center', editorEl);    // Center the current block
formatBlock('blockquote', editorEl);  // Convert block to blockquote
```

### Export a document

```js
import { exportToHtml, exportToMarkdown } from './export.js';

const html = exportToHtml(doc);
const md = exportToMarkdown(doc);
```

### Spellcheck text

```js
import { spellcheckText, suggest } from './spellcheck.js';

const errors = spellcheckText('Ths is a tst'); // finds misspellings
const fixes = suggest('tst');                   // ['test', ...]
```

## Related code references

- Block model definition: `editor.js:1-12`
- OT transform function: `ot.js:705`
- Document serialization: `document.js:242`
- Format helpers: `format.js:60`
- Spellcheck engine: `spellcheck.js:54`
- Track changes diff: `track.js:16`
- Note renumbering: `notes.js:174`
