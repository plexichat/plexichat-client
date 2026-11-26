// WCAG 4.1.2 regression: the icon-only microphone and deafen buttons in the
// user panel are voice-call mute controls. They carried an accessible name and
// a tooltip, but unlike every other voice toggle (Push to Talk, Video, Share
// Screen) their markup declared no `aria-pressed`, so assistive tech had no
// pressed/unpressed state for them until JS happened to wire them up.
// Scalar/attribute source assertions only -- no DOM instantiation/diffing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../../src/app.html', import.meta.url), 'utf8');

function buttonTag(id) {
    const m = html.match(new RegExp('<button\\b[^>]*\\bid="' + id + '"[^>]*>', 'i'));
    return m ? m[0] : '';
}

for (const id of ['mic-btn', 'deafen-btn']) {
    test(`${id} declares an accessible name and an initial pressed state`, () => {
        const tag = buttonTag(id);
        assert.ok(tag, `expected #${id} in app.html`);
        assert.match(tag, /\baria-label\s*=\s*"[^"]+"/i,
            `${id} keeps its accessible name`);
        assert.match(tag, /\baria-pressed\s*=\s*"false"/i,
            `${id} declares an unpressed initial state like the other voice toggles`);
    });
}
