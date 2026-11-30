/**
 * UI-206: the profile modal card is height-bounded, so it must scroll its
 * variable-length content (dynamic badges, status and action buttons)
 * instead of silently clipping it behind `overflow: hidden`.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file` (the
 * committed tree is authoritative; a concurrently staged or stale
 * working-tree copy cannot mask the audited change). Static string/scalar
 * assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');
const REF = process.env.UI206_CSS_REF || 'HEAD';

/** Read a blob from the committed tree, never from the working tree. */
function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: ROOT, encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024 });
}

const profileCss = committedBlob('src/css/features/profile.css').replace(/\/\*[\s\S]*?\*\//g, '');
const modalCss = committedBlob('src/css/components/modals.css').replace(/\/\*[\s\S]*?\*\//g, '');

/** First brace-balanced declaration body of an exact selector. */
function firstBlock(src, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(src);
    assert.ok(match, `${selector} rule not found`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < src.length; i += 1) {
        if (src[i] === '{') depth += 1;
        else if (src[i] === '}') {
            depth -= 1;
            if (depth === 0) return src.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

const card = firstBlock(profileCss, '.modal-profile .modal-content');
const mobile = /@media\s*\(width\s*<=\s*600px\)\s*\{[\s\S]*?\.modal-profile \.modal-content\s*\{([^}]*)\}/.exec(profileCss);
assert.ok(mobile, 'mobile profile card rule not found');
const mobileCard = mobile[1];
const baseModal = firstBlock(modalCss, '.modal-content');

test('the base modal card is a bounded scroll region (sibling rule)', () => {
    assert.match(baseModal, /max-height:\s*90vh\s*;/, 'base modal must be height-bounded');
    assert.match(baseModal, /overflow-y:\s*auto\s*;/, 'sibling modal contents declare vertical scroll');
});

test('the mobile profile card stays height-bounded', () => {
    assert.match(mobileCard, /max-height:\s*calc\(100dvh - 32px\)\s*;/);
});

test('the bounded profile card scrolls long content instead of clipping it', () => {
    // stylelint folds the overflow-x/overflow-y longhands into the equivalent
    // `overflow: <x> <y>` shorthand (x axis first). Validate the exact two-axis
    // value rather than a formatting-specific longhand spelling.
    const shorthand = card.match(/(?:^|[;\s])overflow:\s*([^;]+);/);
    assert.ok(shorthand, 'bounded profile card must declare an overflow shorthand');
    const axes = shorthand[1].trim().split(/\s+/);
    assert.equal(axes.length, 2, 'overflow must set both axes explicitly (x then y)');
    assert.equal(axes[0], 'hidden', 'horizontal clip keeps the banner inside the rounded corners');
    assert.equal(axes[1], 'auto', 'bounded profile card must scroll vertically');
    // A longhand after the shorthand would silently override that axis.
    assert.doesNotMatch(card, /overflow-[xy]\s*:/, 'no overflow longhand may override the shorthand axes');
});

test('short-content geometry is unchanged', () => {
    assert.match(card, /width:\s*min\(400px,\s*calc\(100vw - 32px\)\)\s*;/);
    assert.match(card, /max-width:\s*400px\s*;/);
    assert.match(card, /padding:\s*0\s*;/);
    assert.match(card, /border-radius:\s*var\(--radius-lg\)\s*;/);
});
