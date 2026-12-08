/**
 * Artifacts pane mobile stacking.
 *
 * At <=768px `.artifacts-pane` becomes a fixed right-hand drawer. It kept
 * `z-index: var(--z-drawer, 100)` -- a token that does not exist in the design
 * system -- so the fallback 100 put the drawer under the sticky top bar /
 * mobile sidebars (--z-sticky 200, --z-sidebar 300) and the bottom nav
 * (--z-nav 400): the pane header, its close button and the last artifact rows
 * were covered. It now uses the shared drawer tier (--z-sidebar) like the
 * thread panels, and reserves the nav height plus the safe areas exactly as
 * they do. The create menu moves to the shared menu tier (--z-context-menu)
 * so the raised drawer cannot bury it.
 *
 * Stylesheets come from committed HEAD blobs via `git cat-file` (the committed
 * tree is authoritative; a concurrently staged or stale working-tree copy
 * cannot mask the audited change). Scalar CSS text assertions only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const REF = process.env.ARTIFACTS_CSS_REF || 'HEAD';

const env = { ...process.env };
delete env.GIT_DIR;
delete env.GIT_WORK_TREE;
delete env.GIT_INDEX_FILE;

/** Read a blob from the committed tree, never from the working tree. */
function committedBlob(relPath) {
    return execFileSync('git', ['cat-file', 'blob', `${REF}:${relPath}`], {
        cwd: ROOT, encoding: 'utf8', env, maxBuffer: 8 * 1024 * 1024,
    });
}

const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');
const artifacts = strip(committedBlob('src/css/features/artifacts.css'));
const variables = strip(committedBlob('src/css/base/variables.css'));

/** Brace-balanced body of the first block opened after `marker`. */
function balancedBlockAfter(source, marker) {
    const start = source.indexOf(marker);
    assert.notEqual(start, -1, `missing: ${marker}`);
    const open = source.indexOf('{', start);
    assert.notEqual(open, -1, `missing block for: ${marker}`);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced block: ${marker}`);
}

/** First brace-balanced declaration body of an exact selector. */
function blockFor(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(?:^|\\n)\\s*${escaped}\\s*\\{`).exec(source);
    assert.ok(match, `missing rule: ${selector}`);
    const open = match.index + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail(`unbalanced rule: ${selector}`);
}

function zToken(name) {
    const match = new RegExp(`--${name}:\\s*(\\d+)\\s*;`).exec(variables);
    assert.ok(match, `missing --${name} in the shared z-index scale`);
    return Number(match[1]);
}

const mobile = balancedBlockAfter(artifacts, '@media (width <= 768px)');

test('the mobile artifacts pane is a fixed drawer on the shared drawer tier', () => {
    const pane = blockFor(mobile, '.artifacts-pane');
    assert.match(pane, /position:\s*fixed\s*;/);
    assert.match(pane, /z-index:\s*var\(--z-sidebar\)\s*;/);
    assert.doesNotMatch(pane, /z-index:\s*var\(--z-drawer/, '--z-drawer is not a design-system token');
    assert.doesNotMatch(pane, /z-index:\s*\d+\s*;/, 'no magic-number stacking');
});

test('the drawer clears the top bar but stays under the bottom nav', () => {
    assert.ok(zToken('z-sidebar') > zToken('z-sticky'), 'drawer must cover the sticky top bar');
    assert.ok(zToken('z-sidebar') > zToken('z-dropdown'), 'drawer must cover anchored dropdowns');
    assert.ok(zToken('z-nav') > zToken('z-sidebar'), 'nav remains the top app-chrome surface');
    assert.ok(zToken('z-modal-backdrop') > zToken('z-nav'), 'drawers stay below modal layers');
});

test('the drawer reserves the bottom nav and the safe areas', () => {
    const rule = blockFor(mobile, 'body.mobile-layout .artifacts-pane');
    assert.match(rule, /padding-top:\s*var\(--safe-area-top\)\s*;/);
    assert.match(
        rule,
        /padding-bottom:\s*calc\(var\(--mobile-nav-height\)\s*\+\s*var\(--safe-area-bottom\)\)\s*;/,
    );
});

test('keyboard-open state drops the hidden nav reservation', () => {
    const rule = blockFor(mobile, 'body.mobile-layout.keyboard-visible .artifacts-pane');
    assert.match(rule, /padding-bottom:\s*0\s*;/);
});

test('the create menu stays a popup above the drawer', () => {
    const menu = blockFor(artifacts, '.artifacts-create-menu');
    assert.match(menu, /z-index:\s*var\(--z-context-menu\)\s*;/);
    assert.ok(zToken('z-context-menu') > zToken('z-sidebar'), 'menu must not be buried by the raised drawer');
    assert.ok(zToken('z-context-menu') < zToken('z-tooltip'), 'tooltips still win over menus');
    assert.ok(zToken('z-context-menu') < zToken('z-toast'), 'toasts still win over menus');
});

test('referenced tokens exist in the design system', () => {
    for (const token of ['--z-sidebar', '--safe-area-top', '--safe-area-bottom', '--mobile-nav-height']) {
        assert.match(variables, new RegExp(`${token}:`), `${token} must be defined`);
    }
});
