# Settings Artifacts

This directory contains per-artifact settings modules that synchronize user
preferences between the browser UI and the PlexiAPI cloud settings store.

## Overview

Each artifact (PlexiScribe, PlexiScript, PlexiSum, Whiteboard) has its own
settings file that:

1. Loads saved settings from `PlexiAPI.getSettings()` on initialization.
2. Applies each setting to the corresponding DOM element (checkbox or select).
3. Wires change listeners that persist updates via `PlexiAPI.updateSettings()`.

Settings are stored in `localStorage` as a fast local cache and synced to the
server as a best-effort background operation.

## Key files

| File | Purpose |
|------|---------|
| `plexiscribe.js` | PlexiScribe preferences: dark mode, ruler, spell check, default font/size, zoom, auto-save |
| `plexiscript.js` | PlexiScript preferences: theme, font size, tab size, word wrap, minimap, line numbers, ligatures, auto-save |
| `plexisum.js` | PlexiSum render quality: auto/balanced/low pixel-ratio cap |
| `whiteboard.js` | Whiteboard preferences: default color/width, grid toggle, auto-save |

## Usage examples

### Initialize settings on page load

```js
import { initPlexiscribeSettings } from './settings/artifacts/plexiscribe.js';
import { initPlexiscriptSettings } from './settings/artifacts/plexiscript.js';

await initPlexiscribeSettings();
await initPlexiscriptSettings();
```

### Setting sync pattern

Each file follows the same internal pattern:

```js
// 1. Load from cloud
const result = await window.PlexiAPI.getSettings();
const value = result?.settings?.plexiscribe_dark_mode;

// 2. Apply to DOM
const el = document.getElementById('plexiscribe-dark-mode');
el.checked = value === true;

// 3. Sync on change
el.addEventListener('change', () => {
  window.PlexiAPI.updateSettings({ plexiscribe_dark_mode: el.checked });
});
```

## Related code references

- PlexiScribe settings init: `plexiscribe.js:30`
- PlexiScript settings init: `plexiscript.js:31`
- PlexiSum settings init: `plexisum.js:36`
- Whiteboard settings init: `whiteboard.js:27`
