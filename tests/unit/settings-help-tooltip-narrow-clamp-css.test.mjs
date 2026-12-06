/**
 * Visual guard for the settings help tooltip on narrow viewports.
 * Scalar CSS/markup assertions only -- no happy-dom construction or deep diff.
 *
 * `.setting-tooltip::after` centred a bubble up to 280px wide over an 18px
 * help icon. In the mobile layout the icon sits at the left edge of the
 * settings card, so the centred bubble started off-screen and its opening
 * lines were clipped at 320px / 400% zoom (WCAG 1.4.10). Below the mobile
 * breakpoint the bubble is anchored to the icon's left edge and capped to
 * the viewport; the desktop centred geometry is left intact.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_URL = new URL('../../src/css/features/settings.css', import.meta.url);
const HTML_URL = new URL('../../src/settings.html', import.meta.url);
const css = readFileSync(CSS_URL, 'utf8');

/** Declaration body of the first `{ ... }` block after `needle`. */
function blockAfter(cssText, needle) {
  const i = cssText.indexOf(needle);
  assert.notEqual(i, -1, `missing "${needle}" in settings.css`);
  const open = cssText.indexOf('{', i);
  assert.notEqual(open, -1, `no declaration block after "${needle}"`);
  let depth = 0;
  for (let j = open; j < cssText.length; j += 1) {
    if (cssText[j] === '{') depth += 1;
    else if (cssText[j] === '}') {
      depth -= 1;
      if (depth === 0) return cssText.slice(open + 1, j);
    }
  }
  assert.fail(`unbalanced block after "${needle}"`);
}

test('desktop help tooltip keeps its centred, pointer-transparent geometry', () => {
  const tip = blockAfter(css, '.setting-tooltip:hover::after');
  assert.match(tip, /content:\s*attr\(title\)/);
  assert.match(tip, /pointer-events:\s*none\s*;/);
  assert.match(tip, /left:\s*50%\s*;/, 'desktop bubble stays centred over the icon');
  assert.match(tip, /transform:\s*translateX\(-50%\)\s*;/);
  assert.match(tip, /max-width:\s*280px\s*;/);
});

test('narrow settings viewports anchor the bubble inside the viewport', () => {
  const mq = blockAfter(css, '@media (width <= 768px)');
  assert.match(mq, /\.setting-tooltip:hover::after/, 'hover bubble covered');
  assert.match(mq, /\.setting-tooltip:focus-visible::after/, 'keyboard bubble covered');
  assert.match(mq, /left:\s*0\s*;/, 'anchor the bubble to the icon edge, not its centre');
  assert.match(mq, /transform:\s*none\s*;/, 'drop the desktop -50% translate');
  assert.match(mq, /max-width:\s*calc\(100vw\s*-\s*48px\)/, 'cap the bubble to the viewport');
});

test('the help tooltip is rendered in the Voice settings card', () => {
  const html = readFileSync(HTML_URL, 'utf8');
  const voice = html.indexOf('<section id="voice-section"');
  assert.notEqual(voice, -1, 'voice settings section missing');
  const end = html.indexOf('</section>', voice);
  const markup = html.slice(voice, end);
  assert.match(markup, /class="setting-tooltip"/);
  assert.match(markup, /title="[^"]{40,}"/, 'help bubble carries long guidance copy');
});
