// A11y regression: the whiteboard note popup dismiss control is an icon-only
// <button> whose only content is a bare <i class="ph ph-x"> icon. Without an
// accessible name, assistive tech announces a bare "button". Scalar source
// checks only -- no happy-dom DOM construction or deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/whiteboard/minimap-notes.js', import.meta.url), 'utf8');

function closeButtonWindow() {
    const lines = SRC.split('\n');
    const i = lines.findIndex((l) => /closeBtn\.className\s*=\s*["']icon-btn["']/.test(l));
    assert.ok(i >= 0, 'icon-only close button exists');
    return lines.slice(i, i + 6).join('\n');
}

test('whiteboard note popup close button keeps its bare ph-x icon', () => {
    assert.match(closeButtonWindow(), /<i class="ph ph-x"><\/i>/, 'icon-only glyph preserved');
});

test('whiteboard note popup close button has an accessible name', () => {
    assert.match(
        closeButtonWindow(),
        /setAttribute\(\s*["']aria-label["']\s*,\s*["']Close note popup["']\s*\)/,
        'icon-only control must expose aria-label',
    );
});
