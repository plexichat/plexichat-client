// Regression: the PlexiSuite app-switcher trigger (#plexisuite-switcher-btn)
// opens the #plexisuite-switcher popup (role="menu") and mirrors its state via
// aria-expanded, but never declared aria-haspopup, so assistive tech could not
// announce what kind of popup it controlled. Its sibling triggers already do:
// the launcher brand uses aria-haspopup="dialog" and the settings trigger uses
// "menu". Scalar/attribute source assertions only -- no DOM instantiation or
// deep diffs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// During local landing these point at the exact staged blobs being committed;
// on a normal checkout they fall back to the real source files.
const appSource = process.env.UX173_APP_HTML
    || new URL('../../src/app.html', import.meta.url);
const suiteSource = process.env.UX173_SUITE_HTML
    || new URL('../../src/suite.html', import.meta.url);

function switcherButton(src) {
    const m = src.match(/<button\b[^>]*\bid="plexisuite-switcher-btn"[^>]*>/i);
    return m ? m[0] : '';
}

for (const [label, source] of [['app.html', appSource], ['suite.html', suiteSource]]) {
    const html = readFileSync(source, 'utf8');

    test(`${label}: switcher trigger advertises its menu popup`, () => {
        const btn = switcherButton(html);
        assert.ok(btn, `expected #plexisuite-switcher-btn in ${label}`);
        assert.match(btn, /\baria-haspopup="menu"/,
            'the trigger for a role="menu" popup must declare aria-haspopup="menu"');
        assert.match(btn, /\baria-expanded="false"/,
            'the initial collapsed state must be preserved');
        assert.match(btn, /\baria-controls="plexisuite-switcher"/,
            'the controlled popup reference must be preserved');
    });

    test(`${label}: the controlled switcher is a menu`, () => {
        assert.match(html, /id="plexisuite-switcher"[^>]*\brole="menu"/,
            'the popup is a menu, so aria-haspopup="menu" is the correct value');
    });
}
