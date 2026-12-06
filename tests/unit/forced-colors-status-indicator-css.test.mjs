/**
 * Windows High Contrast / `forced-colors: active` regression for the status dot.
 *
 * `.status-indicator.<state>` (components/cards.css) marks the settings
 * connection state and federated presence rows in join.js only with an author
 * `background` plus a `box-shadow`. forced-colors collapses author backgrounds
 * to the system Canvas colour and strips shadows, so online / idle / dnd /
 * offline / invisible / checking all rendered as the same plain dot and remote
 * presence disappeared. The sibling presence indicators already carry a
 * forced-colors system-colour mapping; this dot did not. The fallback maps
 * each state to a distinct system colour plus a CanvasText edge, leaving the
 * normal theme exactly as authored.
 *
 * Scalar stylesheet-text assertions only - no happy-dom / DOM deep diffs. CSS
 * is read from a committed blob (the working tree may hold decoys); set
 * UI242_CSS_REF to pin a revision for non-vacuity checks.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const GIT_DIR = path.join(REPO_ROOT, '.git');
const CSS_PATH = 'src/css/components/cards.css';
const REF = process.env.UI242_CSS_REF || 'HEAD';
const MARKER = '@media (forced-colors: active)';

function committedBlob(relPath) {
    const env = { ...process.env };
    delete env.GIT_DIR;
    delete env.GIT_WORK_TREE;
    delete env.GIT_INDEX_FILE;
    return execFileSync('git', [
        `--git-dir=${GIT_DIR}`,
        `--work-tree=${REPO_ROOT}`,
        'cat-file', 'blob', `${REF}:${relPath}`,
    ], { cwd: REPO_ROOT, encoding: 'utf8', env, maxBuffer: 64 * 1024 * 1024 });
}

const css = committedBlob(CSS_PATH);

/** Body of the balanced `{ ... }` block whose opening brace follows `from`. */
function blockBody(source, from) {
    const open = source.indexOf('{', from);
    assert.notEqual(open, -1, 'expected an opening brace');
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

function ruleBody(source, literal) {
    const at = source.indexOf(literal);
    assert.notEqual(at, -1, `missing rule starting with \`${literal}\``);
    return blockBody(source, at);
}

/** Every `@media (forced-colors: active)` block, with its start offset/body. */
function forcedColorsBlocks(source) {
    const blocks = [];
    let from = 0;
    for (;;) {
        const start = source.indexOf(MARKER, from);
        if (start === -1) break;
        const open = source.indexOf('{', start);
        assert.notEqual(open, -1, 'forced-colors block has no opening brace');
        let depth = 0;
        let end = -1;
        for (let i = open; i < source.length; i += 1) {
            if (source[i] === '{') depth += 1;
            else if (source[i] === '}') {
                depth -= 1;
                if (depth === 0) { end = i; break; }
            }
        }
        assert.notEqual(end, -1, 'unbalanced forced-colors media block');
        blocks.push({ start, body: source.slice(open + 1, end) });
        from = end + 1;
    }
    return blocks;
}

const statusFallback = () => forcedColorsBlocks(css).find((b) => b.body.includes('.status-indicator')) ?? null;

test('normal theme keeps every author-coloured status state unchanged', () => {
    const normal = css.split(MARKER)[0];
    const expected = [
        ['.status-indicator.online {', /background:\s*var\(--success\)\s*;/],
        ['.status-indicator.offline {', /background:\s*var\(--error\)\s*;/],
        ['.status-indicator.checking {', /background:\s*var\(--warning\)\s*;/],
        ['.status-indicator.idle {', /background:\s*var\(--warning\)\s*;/],
        ['.status-indicator.dnd {', /background:\s*var\(--error\)\s*;/],
        ['.status-indicator.invisible {', /background:\s*var\(--text-muted\)\s*;/],
    ];
    for (const [selector, pattern] of expected) {
        assert.match(ruleBody(normal, selector), pattern,
            `normal theme still paints ${selector} with its author token`);
    }
});

test('a forced-colors fallback covers the status dot after the normal rules', () => {
    const fc = statusFallback();
    assert.ok(fc, 'expected a forced-colors block covering .status-indicator');
    assert.equal(fc.start > css.indexOf('.status-indicator.online {'), true,
        'the fallback must come after the normal status rules to win the cascade');
});

test('forced-colors keeps a system edge and five distinct state fills', () => {
    const fc = statusFallback();
    assert.ok(fc, 'expected a forced-colors block covering .status-indicator');

    const base = ruleBody(fc.body, '.status-indicator {');
    assert.match(base, /border:\s*1px\s+solid\s+CanvasText\s*;/,
        'a CanvasText edge keeps the dot visible against the avatar/surface');
    assert.match(base, /background:\s*Canvas\s*;/, 'base fill is the system canvas');

    const systemColours = new Set([
        'Canvas', 'CanvasText', 'Highlight', 'HighlightText', 'LinkText',
        'VisitedText', 'ActiveText', 'ButtonFace', 'ButtonText', 'Field',
        'FieldText', 'GrayText', 'AccentColor', 'AccentColorText',
    ]);
    const fillFor = (selector) => {
        const match = ruleBody(fc.body, selector).match(/background:\s*([A-Za-z]+)\s*;/);
        assert.ok(match, `${selector} must use a system-colour background`);
        return match[1];
    };
    const fills = {
        online: fillFor('.status-indicator.online'),
        idle: fillFor('.status-indicator.idle'),
        dnd: fillFor('.status-indicator.dnd'),
        checking: fillFor('.status-indicator.checking'),
        offline: fillFor('.status-indicator.offline'),
    };
    for (const [state, colour] of Object.entries(fills)) {
        assert.equal(systemColours.has(colour), true,
            `${state} must resolve to a system colour, got ${colour}`);
    }
    assert.equal(fills.offline, fillFor('.status-indicator.invisible'),
        'offline and invisible share the one inactive cue, as sibling dots do');
    assert.equal(new Set(Object.values(fills)).size, 5,
        'online / idle / dnd / checking / inactive must be visually distinct');

    assert.equal(fc.body.includes('var(--'), false,
        'author tokens collapse in forced-colors and must not carry the state');
    assert.equal(/box-shadow/.test(fc.body), false,
        'box-shadows are stripped and must not carry the state');
});

test('the mapping matches the sibling presence indicators', () => {
    const members = committedBlob('src/css/features/members.css');
    const sibling = forcedColorsBlocks(members).find((b) => b.body.includes('.member-avatar .presence-dot.online'));
    assert.ok(sibling, 'sibling presence dots must keep their forced-colors mapping');
    assert.match(sibling.body, /background:\s*Highlight\s*;/, 'online');
    assert.match(sibling.body, /background:\s*LinkText\s*;/, 'idle');
    assert.match(sibling.body, /background:\s*ButtonText\s*;/, 'dnd');
    assert.match(sibling.body, /background:\s*GrayText\s*;/, 'offline/invisible');
});
