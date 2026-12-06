/**
 * Critical-path guard for the Emoji / Sticker picker view.
 *
 * entry-main.js imports ./ui, which re-exports ./ui/index.js; that barrel used
 * to import and re-export ./pickers.js statically. The picker graph -- the
 * large static Unicode emoji tables, the sticker renderer and both dialogs --
 * therefore rode every chat load although the view is opened only by the
 * composer emoji/sticker buttons, a reaction picker or a settings emoji field.
 * The adapters keep the window globals synchronous; the chunk is fetched on
 * first open behind one cached dynamic import. Scalar/source assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8');
const entry = read('src/js/entry-main.js');
const uiBridge = read('src/js/ui.js');
const ui = read('src/js/ui/index.js');
const adapter = read('src/js/ui/lazy-pickers.js');

test('the picker view is not on the chat initial import graph', () => {
  assert.match(entry, /import\s+['"]\.\/ui['"]/);
  assert.match(uiBridge, /export\s+\*\s+from\s+['"]\.\/ui\/index\.js['"]/);
  assert.doesNotMatch(ui, /from\s+['"]\.\/pickers\.js['"]/);
  assert.match(ui, /from\s+['"]\.\/lazy-pickers\.js['"]/);
  assert.match(ui, /window\.EmojiPicker\s*=\s*EmojiPicker/);
  assert.match(ui, /window\.StickerPicker\s*=\s*StickerPicker/);
});

test('the picker chunk uses one cached dynamic import with retry', () => {
  assert.match(adapter, /import\(['"]\.\/pickers\.js['"]\)/);
  assert.match(adapter, /if \(!pending\)/);
  assert.match(adapter, /pending = null; \/\/ retry after a transient chunk-load failure/);
});

test('the synchronous globals keep their names and open on demand', () => {
  assert.match(adapter, /const EmojiPicker = \{\}/);
  assert.match(adapter, /const StickerPicker = \{\}/);
  assert.match(adapter, /EmojiPicker\.init = \(\) => \{\}/);
  assert.match(adapter, /EmojiPicker\.show = \(\.\.\.args\)/);
  assert.match(adapter, /StickerPicker\.show = \(\.\.\.args\)/);
  assert.match(adapter, /EmojiPicker\.updateServerEmojis/);
  assert.match(adapter, /StickerPicker\.loadServerStickers/);
});

test('earlier lazy-loading guards stay untouched', () => {
  assert.match(entry, /import\s+['"]\.\/lazy-suite['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-editors['"]/);
  assert.match(entry, /import\s+['"]\.\/lazy-artifact-panel['"]/);
  assert.match(entry, /import\s+['"]\.\/servers['"]/);
  for (const mod of ['suite/launcher', 'artifact-editor', 'plexiscribe', 'plexiscript', 'whiteboard', 'artifact-panel', 'qr', 'pickers']) {
    assert.doesNotMatch(entry, new RegExp(`import\\s+['"]\\./${mod}['"]`));
  }
});
