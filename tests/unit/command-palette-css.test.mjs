/**
 * Dialog-backed command palette styling guard — scalar CSS-text assertions.
 *
 * createCommandPalette() (src/js/ui/command-palette.js) injects a combobox /
 * listbox into the shared dialog service using the `pcx-command-*` classes.
 * None of them had a CSS rule anywhere in the committed cascade: the search
 * input kept its UA width, option rows were bare block text, the active option
 * (tracked by aria-activedescendant + .is-active) had no visible highlight, and
 * the shortcut ran into the label. This test reads stylesheet/JS text only —
 * no happy-dom DOM construction or deep diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(p, import.meta.url), 'utf8');
const css = read('../../src/css/components/command-palette.css').replace(/\/\*[\s\S]*?\*\//g, '');
const js = read('../../src/js/ui/command-palette.js');
const variables = read('../../src/css/base/variables.css');

/** Declaration body of an exact `selector { ... }` rule. */
function blockFor(selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`, 'g');
    let match;
    while ((match = re.exec(css)) !== null) {
        const open = css.indexOf('{', match.index + match[0].length - 1);
        const close = css.indexOf('}', open);
        assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
        return css.slice(open + 1, close);
    }
    assert.fail(`missing CSS rule: ${selector}`);
}

test('the dialog-backed palette emits the previously unruled classes', () => {
    for (const cls of [
        'pcx-command-palette-content', 'pcx-command-search', 'pcx-command-list',
        'pcx-command-group-label', 'pcx-command-option', 'pcx-command-label',
        'pcx-command-shortcut',
    ]) {
        assert.match(js, new RegExp(`className\\s*=\\s*'${cls}'`), `emitter must set .${cls}`);
    }
    assert.match(js, /classList\.toggle\('is-active'/, 'active option is tagged .is-active');
});

test('palette shell and search are themed, not bare UA controls', () => {
    assert.match(blockFor('.pcx-command-palette-content'), /flex-direction:\s*column\s*;/);
    const search = blockFor('.pcx-command-search');
    assert.match(search, /width:\s*100%\s*;/, 'search fills the dialog body');
    assert.match(search, /background:\s*var\(--bg-tertiary\)\s*;/);
    assert.match(search, /border:\s*1px solid var\(--border\)\s*;/);
    assert.match(blockFor('.pcx-command-search:focus-visible'), /border-color:\s*var\(--accent\)\s*;/);
    assert.match(blockFor('.pcx-command-list'), /max-height:.*;\s*[\s\S]*overflow-y:\s*auto\s*;/);
});

test('options carry a themed layout and a visible active cue', () => {
    const option = blockFor('.pcx-command-option');
    assert.match(option, /display:\s*flex\s*;/);
    assert.match(option, /align-items:\s*center\s*;/);
    assert.match(option, /gap:\s*var\(--space-sm\)\s*;/);
    assert.match(css, /\.pcx-command-option:hover\s*,\s*\.pcx-command-option\.is-active\s*,\s*\.pcx-command-option\[aria-selected='true'\]\s*\{[\s\S]*?background:\s*var\(--bg-hover\)\s*;/, 'hover and active share a visible cue');
    assert.match(blockFor('.pcx-command-option[aria-disabled=\'true\']'), /cursor:\s*default\s*;/);
});

test('label and shortcut are laid out with themed ink and no hard-coded colours', () => {
    const label = blockFor('.pcx-command-label');
    assert.match(label, /min-width:\s*0\s*;/);
    assert.match(label, /text-overflow:\s*ellipsis\s*;/);
    const shortcut = blockFor('.pcx-command-shortcut');
    assert.match(shortcut, /color:\s*var\(--text-muted\)\s*;/);
    assert.match(shortcut, /font-size:\s*var\(--text-xs\)\s*;/);
    const section = css.slice(css.indexOf('.pcx-command-palette-content'));
    assert.doesNotMatch(section, /#[0-9a-fA-F]{3,8}\b/, 'palette styles stay token-backed');
    for (const token of ['--bg-tertiary', '--bg-hover', '--text-primary', '--text-secondary', '--text-muted', '--accent', '--border', '--radius']) {
        assert.match(variables, new RegExp(`${token}\\s*:`), `${token} must be a declared token`);
    }
});


test('keyboard-active option has a non-colour cue distinct from hover', () => {
    const activeBlocks = [...css.matchAll(/\.pcx-command-option\.is-active\s*,\s*\.pcx-command-option\[aria-selected='true'\]\s*\{([\s\S]*?)\}/g)];
    assert.ok(activeBlocks.length > 0, 'active-option selectors must be styled');
    assert.ok(
        activeBlocks.some((m) => /box-shadow:\s*inset\s+2px\s+0\s+0\s+currentColor\s*;/i.test(m[1])),
        'active option carries an inset left bar that survives without colour',
    );
    const shared = blockFor(".pcx-command-option:hover,\n.pcx-command-option.is-active,\n.pcx-command-option[aria-selected='true']");
    assert.match(shared, /background:\s*var\(--bg-hover\)\s*;/, 'shared colour cue remains unchanged');
    assert.doesNotMatch(shared, /box-shadow/, 'hover must not gain the active-only bar');
});
