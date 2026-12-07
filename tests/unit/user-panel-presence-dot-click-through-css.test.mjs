/**
 * The user-panel status dot is a decorative sibling of `#user-avatar`, not a
 * child of it: both sit in `.user-avatar-wrapper` and the dot's bottom-right
 * overlay lands inside the avatar's hit area. Without pointer-transparency a
 * click there hits the dot, so the avatar's status-menu click and its profile
 * double-click never fire. Scalar CSS/markup assertions only; no happy-dom.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const css = read('../../src/css/components/avatars.css');
const html = read('../../src/app.html');
const shell = read('../../src/js/app/listeners-shell.js');

/** Declaration body of an exact `selector { ... }` rule. */
function ruleBody(source, selector) {
    const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const match = new RegExp(`(^|\\})\\s*${escaped}\\s*\\{([\\s\\S]*?)\\}`, 'm').exec(source);
    assert.ok(match, `expected an exact \`${selector} { ... }\` rule in avatars.css`);
    return match[2];
}

test('user-panel status dot never captures pointer events', () => {
    assert.match(
        ruleBody(css, '.user-avatar-wrapper .presence-dot'),
        /pointer-events:\s*none\s*;/,
        'decorative dot sibling must be pointer-transparent',
    );
});

test('the base dot is an absolutely positioned overlay over the avatar', () => {
    assert.match(ruleBody(css, '.user-avatar-wrapper'), /position:\s*relative\s*;/);
    const dot = ruleBody(css, '.presence-dot');
    assert.match(dot, /position:\s*absolute\s*;/, 'dot overlays its wrapper');
    assert.match(dot, /right:\s*0\s*;/, 'dot sits on the avatar right edge');
    assert.match(dot, /bottom:\s*0\s*;/, 'dot sits on the avatar bottom edge');
});

test('non-vacuity: dot is a sibling of an interactive avatar', () => {
    assert.match(
        html,
        /id="user-avatar"[\s\S]{0,200}?<\/div>\s*<div[\s\S]{0,200}?id="user-presence-dot"/,
        'presence dot is a sibling, not a child, of #user-avatar',
    );
    assert.match(shell, /getElementById\("user-avatar"\)/);
    assert.match(shell, /userAvatar\.addEventListener\("click"/);
});
