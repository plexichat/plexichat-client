/**
 * PlexiStash floating upload-queue panel: geometry and surface contract.
 *
 * upload.js builds the queue overlay at runtime (`ensureQueuePanel()`) and
 * appends it to <body>, documenting it as a floating panel in the bottom-right
 * above toasts. None of `.plexistash-upload-queue`, `-head`, `-count` or
 * `-list` had a rule anywhere in the committed cascade, so the panel rendered
 * in normal flow after the 100dvh app shell: off-screen, with no surface, no
 * viewport cap and no scroll region, leaving the per-row progress / error /
 * cancel / retry controls unreachable once the list grew.
 *
 * Scalar CSS-text assertions only; no happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const CSS = fs.readFileSync(
    fileURLToPath(new URL('../../src/css/suite/plexistash.css', import.meta.url)),
    'utf8',
);
const UPLOAD_JS = fs.readFileSync(
    fileURLToPath(new URL('../../src/js/suite/apps/plexistash/upload.js', import.meta.url)),
    'utf8',
);

/** Declaration body of an exact `selector { ... }` rule (comments stripped). */
function ruleBody(source, selector) {
    const plain = source.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(plain);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in suite/plexistash.css`);
    return match[2];
}

/** Value of a single declaration inside a rule body. */
function valueOf(block, prop) {
    const match = new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([^;]+)`, 'm').exec(block);
    assert.ok(match, `missing declaration: ${prop}`);
    return match[1].trim();
}

test('upload.js really builds the queue panel these rules target (non-vacuity)', () => {
    for (const className of [
        'plexistash-upload-queue',
        'plexistash-upload-queue-head',
        'plexistash-upload-queue-count',
        'plexistash-upload-queue-list',
    ]) {
        assert.match(UPLOAD_JS, new RegExp(`className = '${className}'`), `${className} is emitted by upload.js`);
    }
    assert.match(UPLOAD_JS, /document\.body\.appendChild\(queuePanel\)/, 'panel is appended to the document body');
});

test('queue panel floats over the viewport in the bottom-right, above toasts', () => {
    const panel = ruleBody(CSS, '.plexistash-upload-queue');
    assert.equal(valueOf(panel, 'position'), 'fixed', 'panel must leave normal flow');
    assert.match(valueOf(panel, 'right'), /var\(--space-/, 'right inset is token-backed');
    assert.match(valueOf(panel, 'bottom'), /var\(--space-/, 'bottom inset is token-backed');
    assert.equal(valueOf(panel, 'z-index'), 'calc(var(--z-toast) + 1)', 'panel layers above the toast stack');
});

test('queue panel is viewport-capped and scrolls its row list, not the page', () => {
    const panel = ruleBody(CSS, '.plexistash-upload-queue');
    assert.match(valueOf(panel, 'width'), /min\(.*100vw/, 'panel width is capped to the viewport');
    assert.match(valueOf(panel, 'max-height'), /min\(/, 'panel height is capped');
    assert.equal(valueOf(panel, 'overflow'), 'hidden', 'panel clips to its rounded surface');

    const list = ruleBody(CSS, '.plexistash-upload-queue-list');
    assert.equal(valueOf(list, 'min-height'), '0', 'list can shrink inside the capped panel');
    assert.match(valueOf(list, 'overflow-y'), /auto/, 'only the row list scrolls');
    assert.equal(valueOf(list, 'overscroll-behavior'), 'contain', 'list scroll cannot chain to the page');
    assert.match(valueOf(list, 'list-style'), /none/, 'upload rows are not bulleted');
});

test('queue panel head is a shrinkable row with a pinned dismiss control', () => {
    const head = ruleBody(CSS, '.plexistash-upload-queue-head');
    assert.equal(valueOf(head, 'display'), 'flex', 'head lays out title, count and close in one row');
    assert.equal(valueOf(head, 'min-width'), '0', 'head can shrink at narrow widths');

    const title = ruleBody(CSS, '.plexistash-upload-queue-head > strong');
    assert.match(valueOf(title, 'flex'), /^1\b/, 'title takes the free space');
    assert.match(valueOf(title, 'text-overflow'), /ellipsis/, 'long title is truncated, not wrapped');

    const close = ruleBody(CSS, '.plexistash-upload-queue-close');
    assert.match(valueOf(close, 'flex'), /^0 0 auto/, 'dismiss control keeps its target size');
});

test('queue panel uses elevated-surface tokens instead of literals', () => {
    const panel = ruleBody(CSS, '.plexistash-upload-queue');
    assert.match(valueOf(panel, 'background'), /var\(--bg-elevated\)/, 'panel rides the elevated surface');
    assert.match(valueOf(panel, 'border'), /var\(--border\)/, 'panel border is themed');
    assert.match(valueOf(panel, 'box-shadow'), /var\(--shadow-menu\)/, 'panel elevation matches sibling overlays');
    assert.doesNotMatch(panel, /#[0-9a-f]{3,8}\b/i, 'no hard-coded colour in the panel rule');
});
