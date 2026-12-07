/**
 * Touch long-press must reveal the message action toolbar in the Next theme.
 *
 * mobile.js reveals message actions on touch by adding `.show-actions`
 * (there is no hover to trigger `.message:hover`), and both messages.css
 * and the (hover: none) block in responsive.css paint that state with
 * `display: flex`. The default Next theme, however, rests the toolbar at
 * `opacity: 0` / `translateY(-2px)` and only the `:hover` rule cleared it,
 * so a long-pressed message on touch got a laid-out but invisible toolbar:
 * its react/reply/edit/delete buttons could not be seen or aimed at.
 * Mirror the hover paint for the `.show-actions` state in next.css.
 *
 * Scalar CSS-contract check: read the stylesheets as text and assert the
 * declarations exist. No happy-dom DOM diffing.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const strip = (source) => source.replace(/\/\*[\s\S]*?\*\//g, '');

const NEXT = strip(read('src/css/themes/next.css'));
const MESSAGES = strip(read('src/css/features/messages.css'));
const RESPONSIVE = strip(read('src/css/utilities/responsive.css'));
const MOBILE = read('src/js/mobile.js');

/** Declaration body of the balanced `{ ... }` block following `literal`. */
function ruleBody(source, literal) {
    const at = source.indexOf(literal);
    assert.notEqual(at, -1, 'missing rule: ' + literal);
    const open = source.indexOf('{', at);
    assert.notEqual(open, -1, 'missing opening brace: ' + literal);
    let depth = 0;
    for (let i = open; i < source.length; i += 1) {
        if (source[i] === '{') depth += 1;
        else if (source[i] === '}') {
            depth -= 1;
            if (depth === 0) return source.slice(open + 1, i);
        }
    }
    assert.fail('unbalanced block: ' + literal);
}

const RESTING = 'body.theme-next .message-actions {';
const SHOW_ACTIONS = 'body.theme-next .message.show-actions .message-actions {';

test('non-vacuity: touch adds .show-actions and the base/touch rules lay the toolbar out', () => {
    assert.match(MOBILE, /classList\.add\('show-actions'\)/,
        'mobile.js long-press must add .show-actions (the touch reveal trigger)');
    assert.match(ruleBody(MESSAGES, '.message.show-actions .message-actions {'),
        /display:\s*flex\s*;/,
        'base rule must display the toolbar for .show-actions');
    assert.match(ruleBody(RESPONSIVE, '.message.show-actions .message-actions {'),
        /display:\s*flex\s*;/,
        'hover:none touch rule must display the toolbar for .show-actions');
});

test('Next theme rests the toolbar invisible and only :hover used to clear it', () => {
    const resting = ruleBody(NEXT, RESTING);
    assert.match(resting, /opacity:\s*0\s*;/);
    assert.match(resting, /transform:\s*translateY\(-2px\)\s*;/);
    const hover = ruleBody(NEXT, 'body.theme-next .message:hover .message-actions {');
    assert.match(hover, /opacity:\s*1\s*;/);
    assert.match(hover, /transform:\s*translateY\(0\)\s*;/);
});

test('.show-actions clears the Next resting paint like :hover does', () => {
    const shown = ruleBody(NEXT, SHOW_ACTIONS);
    assert.match(shown, /opacity:\s*1\s*;/,
        'touch-revealed toolbar must set opacity:1 so its buttons are visible');
    assert.match(shown, /transform:\s*translateY\(0\)\s*;/,
        'touch-revealed toolbar must reset the resting translateY offset');
});

test('the touch reveal changes paint/geometry only, not layout', () => {
    const shown = ruleBody(NEXT, SHOW_ACTIONS);
    assert.doesNotMatch(shown,
        /\b(?:display|position|visibility|width|height|min-width|min-height|max-width|max-height|margin|padding|top|left|right|bottom|inset|flex)\s*:/i,
        'the fix must not alter layout or visibility (display comes from the base/touch rules)');
});
