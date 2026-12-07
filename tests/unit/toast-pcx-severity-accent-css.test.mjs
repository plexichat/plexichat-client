/**
 * Severity accents for the manager / toast-center toast states.
 *
 * ui/toast-center.js and ui/toast-manager.js emit `toast pcx-toast
 * pcx-toast--<type>`, so the one-shot `.toast.<type>` rules in toast.css do
 * not apply to them. `warning` and `info` were the only emitted types with no
 * matching rule anywhere in the committed CSS: those toasts had no accent bar
 * and were visually indistinguishable from an undecorated notification.
 * The fix adds token-backed accents for just those two states.
 *
 * Reads stylesheet/JS text only — scalar/attribute assertions, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../../src/css/components/toast.css', import.meta.url), 'utf8');
const vars = readFileSync(new URL('../../src/css/base/variables.css', import.meta.url), 'utf8');
const centerJs = readFileSync(new URL('../../src/js/ui/toast-center.js', import.meta.url), 'utf8');
const managerJs = readFileSync(new URL('../../src/js/ui/toast-manager.js', import.meta.url), 'utf8');

/** Exact declaration block (comments stripped, brace-balanced). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

test('both managers emit the pcx-toast severity state classes', () => {
    assert.equal(centerJs.includes('`toast pcx-toast pcx-toast--${type}`'), true);
    assert.equal(managerJs.includes('`toast pcx-toast pcx-toast--${type}`'), true);
    assert.equal(centerJs.includes("warning: shortcut('warning')"), true);
    assert.equal(centerJs.includes("options.type || 'info'"), true);
});

test('warning and info pcx-toast states have their own accent rule', () => {
    assert.match(blockFor('.toast.pcx-toast--warning'),
        /border-left:\s*4px solid var\(--warning\)\s*;/);
    assert.match(blockFor('.toast.pcx-toast--info'),
        /border-left:\s*4px solid var\(--accent\)\s*;/);
});

test('the accents reuse tokens already declared and used by one-shot toasts', () => {
    assert.equal(/--warning:/.test(vars), true);
    assert.equal(/--accent:/.test(vars), true);
    assert.match(blockFor('.toast.warning'), /var\(--warning\)/);
    assert.match(blockFor('.toast.info'), /var\(--accent\)/);
});
