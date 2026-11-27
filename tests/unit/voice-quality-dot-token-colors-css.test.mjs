/**
 * Voice connection-quality states - scalar CSS-text assertions only.
 *
 * The voice call renders each participant's connection quality with bare CSS
 * colour keywords: media.js mounts the dot with `style="background:green"` and
 * ui.js repaints it with `green` / `yellow` / `red`. Bare `green` is ~2.4:1
 * against the panel surface (below WCAG 1.4.11's 3:1) and no bucket follows the
 * active theme. features/voice.css now binds each announced quality state to
 * the existing success / warning / danger design tokens. No DOM, no deep diff,
 * no JS changes -- just text/scalar assertions on the committed sources.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = readFileSync(
    new URL('../../src/css/features/voice.css', import.meta.url),
    'utf8',
);
const MEDIA_JS = readFileSync(
    new URL('../../src/js/voice/media.js', import.meta.url),
    'utf8',
);
const UI_JS = readFileSync(
    new URL('../../src/js/voice/ui.js', import.meta.url),
    'utf8',
);

/** Declaration body of a single-selector rule, ignoring comments. */
function blockFor(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    for (const m of plain.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        const sels = m[1].split(',').map(s => s.trim().replace(/\s+/g, ' '));
        if (sels.includes(selector.trim())) return m[2];
    }
    assert.fail(`expected a \`${selector} { ... }\` rule`);
}

const STATES = [
    ['Good', '--success'],
    ['Fair', '--warning'],
    ['Poor', '--danger'],
];

test('renderer really emits bare quality colours (non-vacuity)', () => {
    assert.match(MEDIA_JS, /class="voice-quality-dot"/, 'media.js mounts the quality dot');
    assert.match(MEDIA_JS, /style="background:green"/, 'initial dot uses a bare colour');
    assert.match(UI_JS, /let color = 'green'/, 'good bucket uses a bare colour');
    assert.match(UI_JS, /color = 'red'/, 'poor bucket uses a bare colour');
    assert.match(UI_JS, /color = 'yellow'/, 'fair bucket uses a bare colour');
    assert.match(UI_JS, /el\.style\.background = color/, 'repaint writes the inline fill');
});

test('each announced quality state has a token-backed rule in voice.css', () => {
    for (const [label, token] of STATES) {
        const selector = `.voice-quality-dot[aria-label="Connection quality: ${label}"]`;
        const rule = blockFor(CSS, selector);
        assert.match(
            rule,
            new RegExp(`background:\\s*var\\(${token}\\)\\s*!important\\s*;`),
            `${selector} must use ${token} (inline fill needs !important)`,
        );
    }
});

test('quality-state rules introduce no bare colour values', () => {
    for (const [label] of STATES) {
        const selector = `.voice-quality-dot[aria-label="Connection quality: ${label}"]`;
        const rule = blockFor(CSS, selector);
        assert.doesNotMatch(
            rule,
            /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(|\b(?:green|yellow|red|white|black)\b/i,
            `${selector} must not reintroduce a literal colour`,
        );
    }
});

test('already-fixed voice surfaces remain intact', () => {
    const recDot = blockFor(CSS, '.voice-rec-dot');
    assert.match(recDot, /background:\s*var\(--danger\)\s*;/, 'recorder dot fix preserved');
    assert.match(CSS, /\.voice-recorder-panel\s*\{/, 'recorder row fix preserved');
    assert.match(CSS, /@media \(forced-colors: active\)/, 'forced-colors block preserved');
});
