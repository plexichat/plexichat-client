// Attribute/scalar regression: the standalone PlexiScript view replaces the
// entire document body, so it must expose its own main landmark (there is no
// surrounding app shell to provide one). Reads source text only — no DOM
// construction and no deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = readFileSync(new URL('../../src/js/plexiscript.js', import.meta.url), 'utf8');

function standaloneRegion() {
    const start = SRC.indexOf('function renderStandalone(');
    assert.notEqual(start, -1, 'renderStandalone must exist');
    const end = SRC.indexOf('// ---- Remote Operations', start);
    assert.ok(end > start, 'renderStandalone region must be delimited');
    return SRC.slice(start, end);
}

test('PlexiScript standalone view declares a main landmark on its wrapper', () => {
    const region = standaloneRegion();
    const m = region.match(/document\.body\.innerHTML\s*=\s*\n\s*'([^']*)'/);
    assert.ok(m, 'standalone view must assign document.body.innerHTML');
    assert.match(
        m[1],
        /^<(?:main\b|div\b[^>]*\brole="main")/,
        'the standalone wrapper must be a <main> or carry role="main"',
    );
});
