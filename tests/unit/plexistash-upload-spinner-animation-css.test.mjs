/**
 * PlexiStash upload busy-spinner animation (scalar CSS/JS contract check).
 *
 * PlexiStash upload rows set `aria-busy` / `.is-working` and mount the
 * Phosphor `ph-spinner` glyph as their in-flight cue. Phosphor ships only the
 * glyph (a `::before` content rule) and does not animate it, so a busy row
 * reads as a frozen icon while the shared PCX loaders all spin. This guard
 * asserts the scoped rule reuses the existing `pcx-morph-spin` keyframe,
 * cancels it under reduced motion, and touches no layout property or colour
 * literal. All assertions are read as source text; no DOM is constructed.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const PLEXISTASH_CSS = fs.readFileSync(
    new URL('../../src/css/suite/plexistash.css', import.meta.url), 'utf8');
const ANIMATIONS_CSS = fs.readFileSync(
    new URL('../../src/css/utilities/animations.css', import.meta.url), 'utf8');
const UPLOAD_JS = fs.readFileSync(
    new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url), 'utf8');

function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm');
    const m = re.exec(source);
    assert.ok(m, `expected an exact \`${selector} { ... }\` rule`);
    return m[1];
}

function mediaBlocks(source, condition) {
    const out = [];
    const needle = `@media ${condition}`;
    let from = 0;
    for (;;) {
        const at = source.indexOf(needle, from);
        if (at === -1) break;
        const open = source.indexOf('{', at);
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.ok(end !== -1, 'unterminated media block');
        out.push(source.slice(open + 1, end));
        from = end + 1;
    }
    return out;
}

test('live renderer mounts the spinner glyph on a busy PlexiStash upload row', () => {
    assert.match(UPLOAD_JS, /icon\.className = ['"]ph ph-spinner['"]/);
    assert.match(UPLOAD_JS, /row\.setAttribute\(['"]aria-busy['"],\s*['"]true['"]\)/);
});

test('the upload row spinner reuses the shared full-turn spin keyframe', () => {
    const body = ruleBody(PLEXISTASH_CSS, '.plexistash-upload-row .ph-spinner');
    assert.match(body, /animation:\s*pcx-morph-spin\s+1\.1s\s+linear\s+infinite\s*;/);
    const keyframeAt = ANIMATIONS_CSS.indexOf('@keyframes pcx-morph-spin');
    assert.ok(keyframeAt !== -1, 'shared keyframe must be defined');
    assert.match(ANIMATIONS_CSS.slice(keyframeAt), /to\s*\{\s*transform:\s*rotate\(360deg\)\s*;/);
});

test('reduced motion cancels the upload spinner loop without changing layout', () => {
    const blocks = mediaBlocks(PLEXISTASH_CSS, '(prefers-reduced-motion: reduce)');
    const guardBlock = blocks.find((b) => b.includes('.plexistash-upload-row .ph-spinner'));
    assert.ok(guardBlock, 'a reduced-motion block must cancel the upload spinner loop');
    const guard = ruleBody(guardBlock, '.plexistash-upload-row .ph-spinner');
    assert.match(guard, /animation:\s*none\s*!important\s*;/);
    assert.doesNotMatch(
        guard,
        /\b(?:width|height|min-width|min-height|margin|padding|display|position|flex)\s*:/i,
        'the fix must not set any layout property',
    );
});

test('the fix introduces no hard-coded colour literal', () => {
    const body = ruleBody(PLEXISTASH_CSS, '.plexistash-upload-row .ph-spinner');
    assert.doesNotMatch(body, /#[0-9a-f]{3,8}\b/i);
    assert.doesNotMatch(body, /\brgb\(|\boklch\(|\bhsl\(/i);
});
