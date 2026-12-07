/**
 * Composer attachment preview: file-type icon alignment regression.
 *
 * Each `.attachment-preview-item` is a fixed 100px-tall flex column. Image files
 * fill that tile with `.preview-image-wrapper` (flex:1 + centered), but non-image
 * files render their icon in a `.file-icon` div that had *no* CSS rule at all.
 * The bare 32px SVG therefore sat top-left in an otherwise empty tile, visually
 * detached from the centered filename label below it.
 *
 * These tests read the stylesheet as text and assert the `.file-icon` rule uses
 * the same centering pattern as its `.preview-image-wrapper` sibling — scalar
 * CSS-contract checks only, no happy-dom DOM diffing.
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

/** Return the declaration body of the first exact `.file-icon { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in messages.css`);
    return match[2];
}

const fileIcon = () => ruleBody(CSS, '.file-icon');
const imageWrapper = () => ruleBody(CSS, '.preview-image-wrapper');

test('file-type icon fills the preview tile like image previews do', () => {
    assert.match(
        fileIcon(),
        /flex:\s*1\b/,
        '.file-icon must declare `flex: 1` to fill the tile like .preview-image-wrapper',
    );
});

test('file-type icon is centered, aligning it with the filename label', () => {
    const body = fileIcon();
    for (const prop of ['display: flex', 'align-items: center', 'justify-content: center']) {
        assert.match(
            body,
            new RegExp(prop.replace(': ', ':\\s*')),
            `.file-icon must declare \`${prop}\``,
        );
    }
});

test('file-type icon uses the same centering pattern as image previews (no new magic values)', () => {
    const icon = fileIcon();
    const wrapper = imageWrapper();
    for (const value of ['flex: 1', 'display: flex', 'align-items: center', 'justify-content: center']) {
        const re = new RegExp(value.replace(': ', ':\\s*'));
        assert.match(wrapper, re, `.preview-image-wrapper should still use \`${value}\``);
        assert.match(icon, re, `.file-icon should mirror \`${value}\``);
    }
    assert.doesNotMatch(
        icon,
        /#(?:[0-9a-f]{3,8})\b|oklch\(|rgb\(/i,
        '.file-icon must not introduce a hard-coded colour literal',
    );
});
