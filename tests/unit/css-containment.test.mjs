/**
 * CSS containment guard for the app's scrolling regions.
 *
 * Before: scroll panes (channel list, message list, member sidebar, modal
 * bodies, emoji grid) had no containment, so a single message/member mutation
 * invalidated layout and paint for the whole document shell.
 *
 * After: each scroller carries `contain: layout paint`, bounding style/layout
 * invalidation to its own subtree. This test reads the CSS directly so a
 * future "small cleanup" cannot quietly drop the containment again.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS = {
    next: 'src/css/themes/next.css',
    mentions: 'src/css/components/mentions.css',
    emoji: 'src/css/components/emoji-picker.css',
    modals: 'src/css/components/modals.css',
    modalsDeferred: 'src/css/components/modals-deferred.css',
    responsive: 'src/css/utilities/responsive.css',
};

const source = Object.fromEntries(
    Object.entries(CSS).map(([key, file]) => [
        key,
        readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8'),
    ]),
);

/** Index of the `}` matching the `{` at `open`. */
function blockEnd(text, open) {
    let depth = 0;
    for (let i = open; i < text.length; i += 1) {
        if (text[i] === '{') depth += 1;
        else if (text[i] === '}') {
            depth -= 1;
            if (depth === 0) return i;
        }
    }
    return text.length - 1;
}

/** Strip block comments so only declarations remain; prose cannot mimic one. */
function withoutComments(css) {
    return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

/** Collect the declaration blocks for an exact selector prelude. */
function rulesFor(css, selector) {
    const found = [];
    let from = 0;
    while (from < css.length) {
        const at = css.indexOf(selector, from);
        if (at === -1) break;
        // Match only a whole selector token, not a substring of a longer one.
        const before = at === 0 ? '' : css[at - 1];
        const after = css[at + selector.length];
        const isToken = !/[\w-]/.test(before) && /[\s,{]/.test(after);
        from = at + 1;
        if (!isToken) continue;
        const open = css.indexOf('{', at + selector.length);
        if (open === -1) break;
        const close = blockEnd(css, open);
        found.push(css.slice(open + 1, close));
    }
    return found;
}

const CONTAINED = [
    ['next', 'body.theme-next .channel-list'],
    ['next', 'body.theme-next .messages-container'],
    ['next', 'body.theme-next .members-sidebar'],
    ['mentions', '.mention-autocomplete'],
    ['emoji', '#emoji-grid'],
    ['emoji', '.emoji-grid'],
    ['modals', '.modal-content'],
    ['modals', '.pcx-dialog-body'],
    ['modalsDeferred', '.report-preview-content'],
    ['modalsDeferred', '.pdf-preview-modal .pdf-modal-body'],
    ['responsive', 'body.settings-page.mobile-layout .settings-sidebar'],
    ['responsive', 'body.settings-page.mobile-layout .settings-main'],
];

for (const [file, selector] of CONTAINED) {
    test(`${selector} bounds its layout and paint to the scroller`, () => {
        const blocks = rulesFor(source[file], selector);
        assert.ok(blocks.length > 0, `${selector} not found in ${CSS[file]}`);
        assert.ok(
            blocks.some((body) => /contain\s*:\s*layout\s+paint\s*;/.test(body)),
            `${selector} must declare "contain: layout paint" in ${CSS[file]}`,
        );
    });
}

test('every containment declaration uses the layout/paint pair', () => {
    for (const [key, css] of Object.entries(source)) {
        // Comments may mention `contain: layout paint` in prose; only real
        // declarations (bounded by `;` or `}`) count. See responsive.css.
        for (const match of withoutComments(css).matchAll(/contain\s*:\s*([^;}]+)[;}]/g)) {
            assert.match(
                match[1].trim(),
                /^layout\s+paint$/,
                `unexpected contain value in ${CSS[key]}: ${match[1].trim()}`,
            );
        }
    }
});
