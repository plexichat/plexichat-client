/**
 * UI-215: a `text-overflow: ellipsis` declaration only renders when its own
 * rule also supplies `overflow: hidden` (or `clip`) and
 * `white-space: nowrap`. The narrow-screen `.reply-author` rule had the first
 * two but omitted the third, so the ellipsis was a dead declaration even
 * though the sibling `.reply-author` and `.reply-content` rules in
 * messages.css carry the complete trio.
 *
 * Stylesheets are read from committed HEAD blobs via `git cat-file` (the
 * committed tree is authoritative, never a concurrently edited working-tree
 * copy). Scalar/string assertions only -- no happy-dom DOM deep diffs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(ROOT, '.git');
const REF = process.env.UI215_CSS_REF || 'HEAD';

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

function rulesWithContext(css) {
    const plain = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [];
    const stack = [];
    let prelude = '';
    let i = 0;
    while (i < plain.length) {
        const ch = plain[i];
        if (ch === ';') { prelude = ''; i += 1; continue; }
        if (ch === '}') { stack.pop(); prelude = ''; i += 1; continue; }
        if (ch !== '{') { prelude += ch; i += 1; continue; }
        const selector = prelude.trim();
        prelude = '';
        if (selector.startsWith('@')) { stack.push(selector); i += 1; continue; }
        let depth = 0;
        let close = i;
        for (; close < plain.length; close += 1) {
            if (plain[close] === '{') depth += 1;
            else if (plain[close] === '}') { depth -= 1; if (depth === 0) break; }
        }
        rules.push({ selector, body: plain.slice(i + 1, close), atRules: [...stack] });
        i = close + 1;
    }
    return rules;
}

const responsiveRules = rulesWithContext(committedBlob('src/css/utilities/responsive.css'));
const messageRules = rulesWithContext(committedBlob('src/css/features/messages.css'));

const narrow = responsiveRules.filter(
    (rule) => rule.selector === '.reply-author'
      && rule.atRules.some((at) => /width\s*<=\s*768px/.test(at)),
);

test('the narrow .reply-author rule declares the complete ellipsis trio', () => {
    assert.equal(narrow.length, 1, 'expected exactly one narrow-screen .reply-author rule');
    const body = narrow[0].body;
    assert.match(body, /text-overflow:\s*ellipsis\s*;/, 'name ellipsizes when it cannot fit');
    assert.match(body, /overflow:\s*hidden\s*;/, 'name clips to its shrunken box');
    assert.match(body, /white-space:\s*nowrap\s*;/, 'the ellipsis needs an explicit nowrap companion');
    assert.doesNotMatch(body, /white-space:\s*normal\s*;/, 'the name must not wrap');
    assert.equal((body.match(/white-space\s*:/g) || []).length, 1, 'exactly one white-space declaration');
});

test('sibling truncated text rules keep the full trio', () => {
    for (const selector of ['.reply-author', '.reply-content']) {
        const siblings = messageRules.filter((rule) => rule.selector === selector);
        assert.ok(siblings.length > 0, `missing sibling rule: ${selector}`);
        const body = siblings[0].body;
        assert.match(body, /white-space:\s*nowrap\s*;/, `${selector} keeps one line`);
        assert.match(body, /overflow:\s*hidden\s*;/, `${selector} clips`);
        assert.match(body, /text-overflow:\s*ellipsis\s*;/, `${selector} ellipsizes`);
    }
});

test('short-name geometry is unchanged by the companion declaration', () => {
    assert.equal(narrow.length, 1);
    const body = narrow[0].body;
    assert.match(body, /min-width:\s*0\s*;/, 'the flex child still shrinks below min-content');
    assert.doesNotMatch(body, /max-width\s*:/, 'no new width cap changes short names');
    assert.doesNotMatch(body, /font-size\s*:/, 'type size is untouched');
    assert.doesNotMatch(body, /color\s*:/, 'ink colour is untouched');
});
