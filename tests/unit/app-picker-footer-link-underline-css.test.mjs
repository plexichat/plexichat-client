/**
 * PlexiSuite app-picker footer anchors ("Settings", "Back to Chat") were
 * plain body-text links: `text-decoration: none` with a hover colour change
 * only, no underline and no other non-colour cue. Colour-blind readers could
 * not tell them from the surrounding text (WCAG 1.4.1). Give them a token-
 * backed dotted hairline in their own ink, lifted onto the shared 2px spacing
 * token, leaving ink, type, layout and hover treatment unchanged.
 *
 * Reads committed HEAD blobs via git cat-file -- scalar assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';

const GIT_DIR = '/root/code-plexichat/plexichat-client/.git';
const WORK_TREE = '/root/code-plexichat/plexichat-client';
const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

function headBlob(path) {
    return execFileSync(
        'git',
        [`--git-dir=${GIT_DIR}`, `--work-tree=${WORK_TREE}`, 'cat-file', 'blob', `HEAD:${path}`],
        { encoding: 'utf8', env },
    );
}

const css = headBlob('src/css/layout/suite-shell.css');
const shellJs = headBlob('src/js/suite/shell.js');
const variables = headBlob('src/css/base/variables.css');

function blockFor(stylesheet, selector) {
    const plain = stylesheet.replace(/\/\*[\s\S]*?\*\//g, '');
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`);
    const match = re.exec(plain);
    assert.ok(match, `missing CSS rule: ${selector}`);
    const open = plain.indexOf('{', match.index + match[0].length - 1);
    let depth = 0;
    for (let i = open; i < plain.length; i += 1) {
        if (plain[i] === '{') depth += 1;
        else if (plain[i] === '}') {
            depth -= 1;
            if (depth === 0) return plain.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced CSS block for: ${selector}`);
}

const LINK = '.suite-app-picker-footer a';
const HOVER = '.suite-app-picker-footer a:hover,\n.suite-app-picker-footer button:hover';

test('footer really renders semantic anchors as body-text links (non-vacuity)', () => {
    assert.match(shellJs, /const settings = document\.createElement\('a'\)/, 'Settings is an anchor');
    assert.match(shellJs, /const chat = document\.createElement\('a'\)/, 'Back to Chat is an anchor');
    assert.match(shellJs, /footer\.append\(home,\s*settings,\s*chat\)/, 'anchors live in the footer');
    assert.match(css, /\.suite-app-picker-footer a\s*\{/, 'footer anchors have a CSS rule');
});

test('footer anchors carry a persistent token-backed non-colour cue', () => {
    const link = blockFor(css, LINK);
    assert.match(link, /text-decoration:\s*underline dotted currentcolor\s*;/,
        'dotted hairline in the link\'s own ink, present at rest');
    assert.doesNotMatch(link, /text-decoration:\s*none\s*;/, 'no bare text-decoration: none remains');
    assert.match(link, /text-underline-offset:\s*var\(--space-3xs\)\s*;/, 'offset uses the spacing token');
    assert.match(variables, /--space-3xs:\s*2px\b/, '--space-3xs resolves to 2px');
});

test('normal appearance and hover treatment are preserved', () => {
    const link = blockFor(css, LINK);
    const hover = blockFor(css, HOVER);
    assert.match(link, /color:\s*var\(--text-secondary\)\s*;/, 'resting ink unchanged');
    assert.match(hover, /color:\s*var\(--accent-ink-hover\)\s*;/, 'hover ink unchanged');
    assert.doesNotMatch(hover, /text-decoration/, 'hover must not drop the underline');
    assert.doesNotMatch(link + hover, /#[0-9a-fA-F]{3,8}\b|oklch\(|rgb\(/i, 'theme-aware only');
});

test('sibling footer button and layout are untouched', () => {
    assert.match(blockFor(css, '.suite-app-picker-footer button'), /color:\s*var\(--accent-ink\)\s*;/,
        'button ink unchanged');
    assert.match(blockFor(css, '.suite-app-picker-footer'), /font-size:\s*var\(--text-xs\)\s*;/,
        'footer type scale unchanged');
});
