// Regression: the narrow suite breakpoint hides ribbon button text with
// display:none. Those buttons had no aria-label/title, so at that width the
// Home / Search / New / Browse / Settings controls left the accessibility
// tree while remaining keyboard focusable. Attribute/string assertions only;
// no DOM node deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellCss = readFileSync(new URL('../../src/css/layout/suite-shell.css', import.meta.url), 'utf8');
const suiteHtml = readFileSync(new URL('../../src/suite.html', import.meta.url), 'utf8');

test('narrow suite breakpoint hides the ribbon button text', () => {
    assert.match(shellCss, /@media \(width <= 600px\)\s*\{/);
    const start = shellCss.indexOf('@media (width <= 600px)');
    const rest = shellCss.slice(start);
    const close = rest.indexOf('\n}');
    const block = close === -1 ? rest : rest.slice(0, close);
    assert.match(block, /\.suite-ribbon-btn span\s*\{\s*display:\s*none;\s*\}/);
});

test('every suite ribbon button keeps an accessible name when its span is hidden', () => {
    const buttons = [...suiteHtml.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)]
        .filter(([, attrs]) => /\bclass="[^"]*suite-ribbon-btn/.test(attrs));
    assert.ok(buttons.length >= 5, 'the ribbon buttons are present in suite.html');
    for (const [, attrs, body] of buttons) {
        const span = body.match(/<span>([^<]*)<\/span>/);
        assert.ok(span, 'ribbon button has a visible text label');
        const label = span[1].trim();
        assert.ok(label.length > 0, 'visible label is non-empty');
        const aria = attrs.match(/\baria-label="([^"]*)"/);
        assert.ok(aria, `${label} button keeps a name after its span is hidden`);
        assert.equal(aria[1].trim(), label, 'stable name matches the visible label');
    }
    assert.match(suiteHtml, /data-suite-command="home"[^>]*aria-label="Home"/);
});
