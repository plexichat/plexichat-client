/**
 * Active-federated-Join row overflow guard for long instance ids / URLs.
 *
 * `renderJoins` (js/join.js) renders each server-controlled Join into a flex row:
 *   <div class="Join-item">
 *     <div class="Join-info">
 *       <div class="Join-instance">${Join.remote_instance_id}</div>
 *       <div class="Join-url">${Join.remote_url}</div>
 *       <div class="Join-status">...</div>
 *     </div>
 *     <div class="Join-actions"><button>Break Join</button></div>
 *   </div>
 * `.Join-info` is a flex child with `flex: 1` but the default `min-width: auto`,
 * so its automatic minimum size is its min-content width -- the full, unbroken
 * `remote_url` / `remote_instance_id` (URLs have no break opportunities). A long
 * value refuses to shrink and pushes `.Join-actions` (the "Break Join" button)
 * off-screen instead of truncating.
 *
 * Fix: let the flex child shrink with `min-width: 0` and give the two name/URL
 * lines the standard ellipsis pattern (nowrap + overflow:hidden +
 * text-overflow:ellipsis). Normal-length values render unchanged.
 *
 * Read the stylesheet directly -- string/scalar assertions only, no DOM.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const JOIN_CSS = fileURLToPath(new URL('../../src/css/join.css', import.meta.url));
const css = fs.readFileSync(JOIN_CSS, 'utf8');

/** Declaration block for an exact selector (comments stripped). */
function blockFor(selector) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const marker = `${selector} {`;
    const start = plain.indexOf(marker);
    assert.notEqual(start, -1, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', start);
    const close = plain.indexOf('}', open);
    assert.notEqual(close, -1, `unbalanced CSS block for: ${selector}`);
    return plain.slice(open + 1, close);
}

test('Join-info is shrinkable so a long instance id/URL cannot push the Break Join button off-screen', () => {
    const block = blockFor('.Join-info');
    assert.match(block, /flex:\s*1\b/, 'info child must still flex to fill the row');
    assert.match(block, /min-width:\s*0\b/,
        'min-width: 0 lets the flex child shrink below its nowrap min-content width');
});

test('Join instance id and URL clip long values with an ellipsis', () => {
    for (const selector of ['.Join-instance', '.Join-url']) {
        const block = blockFor(selector);
        assert.match(block, /white-space:\s*nowrap\b/, `${selector} must not wrap`);
        assert.match(block, /overflow:\s*hidden\b/, `${selector} must clip`);
        assert.match(block, /text-overflow:\s*ellipsis\b/, `${selector} must ellipsize`);
    }
});

test('the Join row and actions sibling layout are untouched', () => {
    assert.match(blockFor('.Join-item'), /display:\s*flex\b/);
    assert.doesNotMatch(blockFor('.Join-actions'), /text-overflow/);
});
