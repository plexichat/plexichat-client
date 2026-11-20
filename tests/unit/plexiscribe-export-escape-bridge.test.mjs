// Regression: exportToHtml() serialized PlexiScribe block content through the
// mutable `window.escapeHtml` bridge. Editor blocks are attacker-influenced
// (collaboration frames / pasted rich text) and are written into a standalone
// .html document that is downloaded and opened by the user. Any page script —
// or DOM clobbering of a named element — that replaces the bridge with an
// identity function therefore turned a stored block into live markup in the
// exported file (stored XSS in file:// context). The renderer now uses the
// statically imported escaper, which cannot be swapped at runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Window } from 'happy-dom';
import { readFileSync } from 'node:fs';

const window = new Window({ url: 'https://plexichat.example' });
globalThis.window = window;

const { exportToHtml } = await import('../../src/js/plexiscribe/export.js');

const PAYLOAD = '<img src=x onerror="alert(1)"><script>window.__pwned=1</script>';
const QUOTE_PAYLOAD = 'https://x.example/a.png" onerror="alert(2)';

function clobberBridge() {
    // Hostile "escaper": emits the raw value unchanged. If the renderer still
    // read the window bridge, its innerHTML/HTML-document sinks become live.
    window.escapeHtml = (value) => String(value ?? '');
    assert.equal(window.escapeHtml(PAYLOAD), PAYLOAD, 'bridge must be clobbered (non-vacuous)');
}

test('exportToHtml escapes paragraph content with a clobbered bridge', () => {
    clobberBridge();
    const html = exportToHtml({ blocks: [{ type: 'paragraph', content: PAYLOAD }] });

    assert.equal(window.__pwned, undefined, 'no script execution');
    assert.doesNotMatch(html, /<img\b/i, 'no element injected from content');
    assert.doesNotMatch(html, /<script\b/i, 'no script element injected');
    assert.doesNotMatch(html, /onerror\s*=\s*["']/i, 'no event handler injected');
    assert.match(html, /&lt;img/, 'the payload is entity-encoded');
});

test('exportToHtml escapes code blocks and image attributes with a clobbered bridge', () => {
    clobberBridge();
    const html = exportToHtml({
        blocks: [
            { type: 'code_block', content: PAYLOAD },
            { type: 'image', content: QUOTE_PAYLOAD, styles: { alt: '"><script>alert(3)</script>' } },
            { type: 'table', content: PAYLOAD },
        ],
    });

    assert.doesNotMatch(html, /<script\b/i, 'no script element injected');
    assert.doesNotMatch(html, /onerror\s*=\s*["']/i, 'no event handler injected');
    assert.match(html, /&lt;img/, 'the payload is entity-encoded');
    assert.doesNotMatch(html, /src="https:\/\/x\.example\/a\.png" onerror=/, 'image src cannot break out of the attribute');
});

test('exportToHtml source no longer reads the mutable bridge', () => {
    const source = readFileSync(new URL('../../src/js/plexiscribe/export.js', import.meta.url), 'utf8');
    // Ignore prose mentions; only a real call/assignment reads the bridge.
    assert.doesNotMatch(source, /(?:^|[^\w.])\s*window\.escapeHtml\s*\(/, 'must not call the window bridge');
    assert.doesNotMatch(source, /=\s*window\.escapeHtml\b/, 'must not alias the window bridge');
    assert.match(source, /import\s*\{[^}]*\bescapeHtml\b[^}]*\}\s*from\s*['"][^'"]*ui\/sanitize\.js['"]/,
        'must import escapeHtml from ui/sanitize.js');
});
