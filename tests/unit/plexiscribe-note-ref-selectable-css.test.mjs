/**
 * UI-201: the inline footnote/endnote reference is an `<sup>` rendered inside
 * PlexiScribe document text. It is a link-like content marker that readers
 * must be able to include when copying a passage, but committed CSS suppressed
 * selection on it while the surrounding editor text stayed selectable. The
 * suppression is gone; every visual declaration is preserved.
 *
 * CSS is read from the committed HEAD blob via `git cat-file`; scalar/string
 * assertions only, no happy-dom and no DOM deep-diff. UI201_HEAD may pin a
 * candidate commit for the pre-land check; it defaults to HEAD.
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

const REF = (process.env.UI201_HEAD || git('rev-parse', 'HEAD')).trim();
const css = git('cat-file', 'blob', `${REF}:src/css/features/plexiscribe.css`);
const notes = git('cat-file', 'blob', `${REF}:src/js/plexiscribe/notes.js`);

/** Brace-balanced declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unterminated block');
}

const noteRef = ruleBody(css, '.plexiscribe-editor .plexiscribe-note-ref');
const hover = ruleBody(css, '.plexiscribe-editor .plexiscribe-note-ref:hover');
const editor = ruleBody(css, '.plexiscribe-editor');
const ribbon = ruleBody(css, '.plexiscribe-ribbon');

test('inline note references no longer suppress text selection', () => {
    assert.equal(/\buser-select\s*:/.test(noteRef), false,
        'a footnote/endnote marker is copyable document text');
});

test('the note marker keeps every visual declaration', () => {
    assert.match(noteRef, /font-size:\s*0\.7em\s*;/);
    assert.match(noteRef, /line-height:\s*1\s*;/);
    assert.match(noteRef, /vertical-align:\s*super\s*;/);
    assert.match(noteRef, /color:\s*var\(--accent\)\s*;/);
    assert.match(noteRef, /cursor:\s*pointer\s*;/);
    assert.match(noteRef, /margin:\s*0 1px\s*;/);
    assert.match(hover, /text-decoration:\s*underline\s*;/);
});

test('sibling editor content remains selectable', () => {
    assert.equal(/\buser-select\s*:/.test(editor), false,
        'the document body never blocked selection');
});

test('chrome-only suppression on the ribbon is untouched', () => {
    assert.match(ribbon, /user-select:\s*none\s*;/, 'toolbar tabs still suppress selection');
    assert.equal((css.match(/\buser-select:\s*none\s*;/g) || []).length, 1,
        'the ribbon is the only remaining suppression in this stylesheet');
});

test('the reference marker is live document content, not a control', () => {
    assert.match(notes, /'<sup class="' \+ NOTE_REF_CLASS \+ '" contenteditable="false" '/,
        'the marker is a non-editable superscript in the document');
    assert.match(notes, /escapeHtml\(num\) \+ "<\/sup>"/,
        'the visible number is rendered as text inside it');
});
