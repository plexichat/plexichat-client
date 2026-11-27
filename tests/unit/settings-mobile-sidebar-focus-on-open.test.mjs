// Accessibility regression: the settings page mobile navigation drawer is
// opened by a click on #settings-mobile-menu-btn, which lives outside the
// .settings-sidebar in DOM order. Focus stayed on the trigger, so keyboard
// users could not reach the settings nav links or dismiss the drawer without
// a long Tab tour of the page. Both the source module and the shipped classic
// script now land focus inside the drawer on every open path. Scalar source
// assertions only -- no happy-dom DOM deep-diff.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const SRC = new URL('../../src/js/settings-page.js', import.meta.url);
const SHIPPED = new URL('../../public/js/settings-page.js', import.meta.url);
const HTML = new URL('../../src/settings.html', import.meta.url);

function src(url) {
    return readFileSync(url, 'utf8');
}

for (const [label, url] of [['source module', SRC], ['shipped script', SHIPPED]]) {
  test(`${label}: click-opened settings drawer focuses into the panel`, () => {
    const s = src(url);
    assert.ok(
      s.includes('mobileMenuBtn.addEventListener("click", toggleSidebar)'),
      'menu button click toggles the drawer',
    );
    const toggleStart = s.indexOf('function toggleSidebar()');
    assert.ok(toggleStart !== -1, 'toggleSidebar is present');
    const toggleEnd = s.indexOf('if (mobileMenuBtn)', toggleStart);
    assert.ok(toggleEnd > toggleStart, 'toggle body is bounded');
    const toggle = s.slice(toggleStart, toggleEnd);
    assert.ok(toggle.includes('sidebar.classList.add("open")'), 'open path reveals the sidebar');
    assert.ok(toggle.includes('overlay.classList.add("active")'), 'open path activates the overlay');
    assert.ok(toggle.includes('focusSidebarOnOpen(sidebar);'),
      'open branch calls the focus helper after revealing the drawer');
  });

  test(`${label}: focus helper targets first visible control with panel fallback`, () => {
    const s = src(url);
    const helperStart = s.indexOf('function focusSidebarOnOpen(panel) {');
    assert.ok(helperStart !== -1, 'focus helper is defined');
    const toggleStart = s.indexOf('function toggleSidebar()');
    assert.ok(helperStart < toggleStart, 'helper is defined before the toggle that calls it');
    const helper = s.slice(helperStart, toggleStart);
    assert.ok(helper.includes('a[href]'), 'helper considers links');
    assert.ok(helper.includes('button:not([disabled])'), 'helper considers buttons');
    assert.ok(helper.includes("!el.hasAttribute('hidden')"), 'helper skips hidden controls');
    assert.ok(helper.includes('first.focus();'), 'helper focuses the first visible control');
    assert.ok(helper.includes('panel.focus();'), 'helper falls back to the panel itself');
  });
}

test('settings mobile menu trigger sits outside the sidebar in DOM order', () => {
  const html = src(HTML);
  const asideStart = html.indexOf('<aside class="settings-sidebar"');
  const asideEnd = html.indexOf('</aside>', asideStart);
  assert.ok(asideStart !== -1 && asideEnd > asideStart, 'settings sidebar aside is present');
  assert.ok(!html.slice(asideStart, asideEnd).includes('settings-mobile-menu-btn'),
    'trigger is outside the drawer, so focus would otherwise be stranded on it');
});
