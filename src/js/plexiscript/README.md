# PlexiScript

PlexiScript is the code editor and development environment module for PlexiChat.
It provides a multi-language editor powered by CodeMirror 6, with features
including syntax highlighting for 20+ languages, IntelliSense completions,
sandboxed in-browser execution, a step-through debugger, local version control,
and multi-file project management.

## Overview

The editor wraps CodeMirror 6 with a stable public API so callers interact
through simple functions (`createEditor`, `getContent`, `setContent`, etc.)
rather than raw CodeMirror state. A toolbar provides access to language/theme
selection, find & replace, run/debug, file management, and PlexiStash
integration.

## Architecture

The module follows the same `ctx`-based dependency injection pattern as
PlexiScribe. Pure-logic files are DOM-free and unit-testable; UI files handle
DOM creation and event wiring.

```
plexiscript/
├── editor.js          CodeMirror 6 adapter (createEditor, getContent, remote cursors)
├── runtime.js         Sandboxed Web Worker execution with timeout guard
├── debugger.js        Source instrumentation, breakpoint/step logic, worker harness
├── debug-panel.js     Debug overlay UI (breakpoints, call stack, locals, source)
├── intellisense.js    Language keyword/snippet completions and suggestion engine
├── toolbar.js         Toolbar HTML builder and action wiring
├── findreplace.js     Find & Replace bar for the code editor
├── minimap.js         Code minimap overlay
├── persist.js         Serialization to/from artifact payload, snapshot timer
├── project.js         Pure multi-file project model (upsert/remove/validate)
├── project-files.js   File tab UI, disk/stash open, multi-file switching
├── file-handlers.js   Browser file I/O (open, save, import, export)
├── lifecycle.js       Modal creation, fallback modal, editor bootstrap
├── repl.js            Terminal REPL for evaluating JS expressions
├── runpanel.js        Run panel, terminal output, IntelliSense popup
├── icons.js           Phosphor icon SVG map for the toolbar
├── security.js        File validation, path sanitization, binary detection
├── vcs.js             Local version control (commits, diffs, restore)
└── vcs-panel.js       Commit panel UI (list, diff view, restore)
```

## Key files

| File | Purpose |
|------|---------|
| `editor.js` | CodeMirror 6 adapter with remote cursor support and 20+ language modes |
| `runtime.js` | Sandboxed execution via Web Worker with blocked globals and timeout |
| `debugger.js` | Instruments source with `__line(n)` calls, builds debug worker |
| `debug-panel.js` | Debug UI overlay (breakpoints, call stack, locals, source view) |
| `intellisense.js` | Keyword/snippet completions with TextMate-style tab-stop expansion |
| `project.js` | Pure multi-file project model with validation and size limits |
| `vcs.js` | Local version control: commits, line diffs, restore |
| `toolbar.js` | Toolbar builder and all action wiring |
| `security.js` | File validation, path traversal prevention, binary detection |

## Usage examples

### Create an editor

```js
import { createEditor } from './editor.js';

const view = createEditor(container, {
  language: 'javascript',
  theme: 'plexidark',
  fontSize: 14,
  tabSize: 4,
  content: 'console.log("hello");',
});

// Read/write
const code = editorModule.getContent();
editorModule.setContent('new content');
```

### Run code in the sandbox

```js
import { runCodeSandboxed, isRunnableInBrowser } from './runtime.js';

if (isRunnableInBrowser('javascript')) {
  runCodeSandboxed('console.log("hello")', {
    onEvent: (ev) => console.log(ev.type, ev.message),
  });
}
```

Event types: `log` for `console.log` (and `warn`/`info`/`debug`), `stderr`
for `console.error`, `error` for the fatal stop signal (a thrown error or the
sandbox timeout) and `done` for completion. `console.error` streams as
`stderr` precisely so a logged error is not mistaken for the fatal `error`
event -- sending both as `error` ended the run (and printed `$ exit`) as soon
as user code logged one, dropping the rest of its output.

### Get completions

```js
import { suggestCompletions } from './intellisense.js';

const suggestions = suggestCompletions('javascript', 'con', 10);
// [{ label: 'const', insert: undefined }, ...]
```

### Multi-file project

```js
import { upsertFile, removeFile, projectToPayload } from './project.js';

const result = upsertFile(files, { name: 'app.js', content: '...' });
const payload = projectToPayload(result.files, result.id, 'javascript');
```

## Related code references

- CodeMirror 6 setup: `editor.js:1-54`
- Sandbox worker source: `runtime.js:46`
- Debug instrumentation: `debugger.js:202`
- Snippet expansion: `intellisense.js:126`
- File validation: `security.js:7`
- Commit creation: `vcs.js:103`
