/**
 * UI-223: reported-message preview wraps ordinary prose at word boundaries.
 *
 * `.report-preview-content` is filled with the reported message's
 * `message.content` (up to 200 chars of normal user prose) in
 * src/js/modules/messages/message-actions.js. It carried
 * `word-break: break-all`, which breaks words at arbitrary characters even
 * when a space break exists, so sentences in the preview became unreadable.
 * Its sibling `.report-preview-author` (grouped with `.report-user-name`)
 * relies on normal wrapping. Switching to `overflow-wrap: anywhere` keeps the
 * one-character min-content width for genuinely unbreakable tokens, so the
 * capped, scrollable preview box keeps its geometry, while ordinary prose now
 * wraps at spaces.
 *
 * Stylesheets are read from committed HEAD blobs (cat-file) as text only:
 * scalar/string assertions, no happy-dom and no DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GD = '/root/code-plexichat/plexichat-client/.git';
const WT = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function git(...args) {
    return execFileSync('git', ['--git-dir=' + GD, '--work-tree=' + WT, ...args], {
        env, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
}

const HEAD = git('rev-parse', 'HEAD').trim();
const css = git('cat-file', 'blob', HEAD + ':' + 'src/css/components/modals-deferred.css');

/**
 * Brace-balanced declaration body of the rule whose selector list contains
 * `selector`. Grouped rules such as `.a,\n.b { ... }` are supported: the
 * text between the selector and the opening brace may be another selector.
 */
function ruleFor(source, selector) {
    let from = 0;
    while (true) {
        const start = source.indexOf(selector, from);
        assert.notEqual(start, -1, 'missing CSS rule: ' + selector);
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'no opening brace after ' + selector);
        const head = source.slice(start, open);
        if (/[;}]/.test(head)) {
            from = start + selector.length;
            continue;
        }
        let depth = 0;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) return source.slice(open + 1, i);
            }
        }
        throw new Error('unbalanced block for ' + selector);
    }
}

test('reported-message preview wraps prose without arbitrary character breaks', () => {
    const rule = ruleFor(css, '.report-preview-content');
    assert.match(rule, /overflow-wrap:\s*anywhere\s*;/,
        'prose preview must use less aggressive anywhere wrapping');
    assert.equal(/word-break:/.test(rule), false,
        'word-break: break-all must not tear words at arbitrary characters');
    assert.equal(/white-space:\s*nowrap/.test(rule), false,
        'preview must still be allowed to wrap');
});

test('preview scroll-box geometry is preserved', () => {
    const rule = ruleFor(css, '.report-preview-content');
    assert.match(rule, /max-height:\s*100px\s*;/, 'height cap must stay');
    assert.match(rule, /overflow-y:\s*auto\s*;/, 'scroll container must stay');
    assert.match(rule, /contain:\s*layout paint\s*;/, 'containment must stay');
    assert.match(rule, /font-size:\s*var\(--text-sm\)\s*;/, 'ink sizing must stay');
});

test('sibling preview label keeps its normal wrapping', () => {
    const author = ruleFor(css, '.report-preview-author');
    assert.equal(/word-break:/.test(author), false,
        'the author label must keep normal word wrapping');
    assert.equal(/overflow-wrap:/.test(author), false,
        'the author label must keep normal word wrapping');
});
