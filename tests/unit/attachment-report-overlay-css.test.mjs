/**
 * Image-attachment report control: restore the hover/focus overlay that was
 * dropped when static/css was migrated to src/css.
 *
 * `MessageRenderer.renderAttachment()` emits an image attachment as a column
 * flex `.attachment` card: preview link, `.attachment-actions-overlay` holding
 * the `.attachment-report-btn`, then the footer. `messages.js` still wires the
 * button's click handler, but the overlay/button CSS was absent from the
 * committed stylesheet, so the control rendered as an ordinary in-flow row —
 * pushing the footer down and showing a browser-default button instead of
 * floating over the preview. Scalar CSS-text assertions only; no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    path.join(fileURLToPath(new URL('../../src/css', import.meta.url)), 'features/messages.css'),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in messages.css`);
    return match[2];
}

const overlay = () => ruleBody(CSS, '.attachment-actions-overlay');

test('report control is a positioned overlay stacked above the image card', () => {
    const body = overlay();
    assert.match(body, /position:\s*absolute\s*;/, 'overlay must be absolute so it floats over the preview');
    assert.match(body, /top:\s*var\(--space-2\)\s*;/, 'top offset must use a spacing token');
    assert.match(body, /right:\s*var\(--space-2\)\s*;/, 'right offset must use a spacing token');
    assert.match(body, /z-index:\s*\d+\s*;/, 'overlay must stack above in-flow preview/footer siblings');
});

test('report overlay starts hidden and is revealed on hover and keyboard focus', () => {
    assert.match(overlay(), /opacity:\s*0\s*;/, 'overlay must start hidden');
    assert.match(CSS, /\.attachment-image:hover\s+\.attachment-actions-overlay/, 'hover reveal selector');
    assert.match(CSS, /\.attachment-image:focus-within\s+\.attachment-actions-overlay/, 'focus reveal selector for keyboard users');
    const reveal = /\.attachment-image:hover[\s\S]*?\{\s*([^}]*)\}/.exec(CSS);
    assert.ok(reveal, 'reveal rule must exist');
    assert.match(reveal[1], /opacity:\s*1\s*;/, 'reveal must make the overlay visible');
});

test('report button is a centered icon control, not a browser-default button', () => {
    const body = ruleBody(CSS, '.attachment-report-btn');
    for (const decl of ['border: none', 'display: flex', 'align-items: center', 'justify-content: center']) {
        assert.match(body, new RegExp(decl.replace(': ', ':\\s*')), `button must declare \`${decl}\``);
    }
    assert.match(ruleBody(CSS, '.attachment-report-btn svg'), /width:\s*16px\s*;/, 'report glyph width');
});
