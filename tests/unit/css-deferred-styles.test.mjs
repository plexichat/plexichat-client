/**
 * Guard for the critical-path stylesheet split.
 *
 * Before: components/modals.css (611 lines) plus the emoji picker and context
 * menu were imported by entry-main.css, so every page downloaded and parsed
 * dialog/popover CSS it could not possibly render on first paint.
 *
 * After: those view styles live in a deferred bundle fetched by a small loader
 * after the shell is interactive, leaving entry-main.css with critical styles
 * only. These assertions keep the import graph and the load path honest.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');

const eager = read('src/css/entry-main.css');
const deferred = read('src/css/entry-deferred.css');
const modals = read('src/css/components/modals.css');
const modalViews = read('src/css/components/modals-deferred.css');
const loader = read('src/js/css-deferred.js');
const jsEntry = read('src/js/entry-main.js');

test('the eager entry no longer imports deferred view stylesheets', () => {
    for (const path of [
        'components/emoji-picker.css',
        'components/context-menu.css',
        'components/modals-deferred.css',
        'entry-deferred.css',
    ]) {
        assert.doesNotMatch(eager, new RegExp(`@import[^;]*${path.replace('.', '\\.')}`), `${path} must stay off the critical path`);
    }
});

test('the deferred entry owns the rarely-used views', () => {
    for (const path of [
        'components/emoji-picker.css',
        'components/context-menu.css',
        'components/modals-deferred.css',
    ]) {
        assert.match(deferred, new RegExp(`@import\\s+'\\./${path.replace('.', '\\.')}'`));
    }
});

test('the modal split actually moved the heavy view rules out', () => {
    assert.match(modals, /\.modal-content\s*\{/);
    assert.match(modals, /\.pcx-dialog-panel\s*\{/);
    for (const selector of ['.rate-limit-details', '.server-templates', '.pdf-preview-modal', '#report-message-modal']) {
        assert.doesNotMatch(modals, new RegExp(`${selector.replace('.', '\\.')}\\s*\\{`), `${selector} should be deferred`);
        assert.match(modalViews, new RegExp(`${selector.replace('.', '\\.')}\\s*\\{`));
    }
    assert.ok(modalViews.length > 10000, 'deferred views should hold a substantial block of CSS');
});

test('the deferred CSS is fetched with a dynamic import at idle time', () => {
    assert.match(loader, /import\(['"]\.\.\/css\/entry-deferred\.css['"]\)/);
    assert.match(loader, /requestIdleCallback/);
    assert.match(loader, /pending\s*=\s*null/); // retry after a failed fetch
    assert.match(loader, /loadDeferredStyles/);
    assert.match(jsEntry, /import\s+['"]\.\/css-deferred['"]/);
});
