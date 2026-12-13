// Regression: the standalone suite shell popovers -- the app-picker dialog
// (wireAppPicker) and the settings menu (wireSettingsMenu) in suite/shell.js
// -- were the remaining suite popovers that never registered with the shared
// history-dismiss guard. Both are Escape-dismissible, focus-restoring
// popovers opened over the suite hash route, so browser/Android Back
// navigated the route underneath them instead of closing them (the same
// defect class fixed for the launcher suite-switcher). Opening either now
// arms the guard with the Escape-equivalent close (close(true)); every close
// path funnels through close(), which unregisters and pops the marker without
// replaying navigation. App-picker tile/home picks navigate BEFORE close():
// openSuiteHome pushes the new route entry synchronously, so the guard sync
// sees a non-marker current entry and cannot pop over the pick. The paired
// popstate/hashchange leg stays in the launcher router: it consults the guard
// on popstate only and suppresses exactly the hashchange paired with a
// consumed pop at the same href (guardedPopHref); the shell's rail sync
// listeners are idempotent same-hash syncs and need no change.
// Scalar/source assertions only -- shell.js auto-boots on import, so wiring
// is verified at source level like suite-settings-menu-focus.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const shellSrc = readFileSync(new URL('../../src/js/suite/shell.js', import.meta.url), 'utf8');
const routerSrc = readFileSync(new URL('../../src/js/suite/launcher/router.js', import.meta.url), 'utf8');

function bodyOf(fnName, src = shellSrc) {
    const start = src.indexOf(`function ${fnName}()`);
    assert.ok(start >= 0, `${fnName} exists`);
    const end = src.indexOf('\nfunction ', start + 1);
    return end >= 0 ? src.slice(start, end) : src.slice(start);
}

test('shell imports the shared history-dismiss guard', () => {
    assert.equal(
        shellSrc.includes("from '../ui/history-dismiss.js'"),
        true,
        'suite/shell.js imports the shared guard used by the launcher switcher',
    );
    assert.equal(shellSrc.includes('registerHistoryDismiss'), true, 'shell can arm the guard');
    assert.equal(shellSrc.includes('unregisterHistoryDismiss'), true, 'shell can drop the guard on close');
});

test('app picker arms Back-dismiss on open and drops it on every close path', () => {
    const picker = bodyOf('wireAppPicker');
    assert.equal(
        picker.includes("registerHistoryDismiss('suite-app-picker', () => close(true))"),
        true,
        'revealing the picker registers the Escape-equivalent close(true)',
    );
    assert.equal(
        picker.includes("unregisterHistoryDismiss('suite-app-picker')"),
        true,
        'the picker close() funnel unregisters the guard',
    );
});

test('app picker tile picks navigate before close so the marker cleanup cannot pop over the pick', () => {
    const picker = bodyOf('wireAppPicker');
    const recentPick = picker.indexOf('openSuiteApp(id);');
    const gridPick = picker.indexOf('openSuiteApp(manifest.id);');
    const homePick = picker.indexOf('void window.openSuiteHome();');
    assert.ok(recentPick >= 0, 'recent tile pick handler present');
    assert.ok(gridPick >= 0, 'grid tile pick handler present');
    assert.ok(homePick >= 0, 'footer home pick handler present');
    assert.equal(
        picker.indexOf('close();', recentPick) > recentPick,
        true,
        'recent tile: openSuiteApp runs before close()',
    );
    assert.equal(
        picker.indexOf('close();', gridPick) > gridPick,
        true,
        'grid tile: openSuiteApp runs before close()',
    );
    assert.equal(
        picker.indexOf('close();', homePick) > homePick,
        true,
        'footer home: openSuiteHome runs before close()',
    );
});

test('settings menu arms Back-dismiss on open and drops it on close', () => {
    const menu = bodyOf('wireSettingsMenu');
    assert.equal(
        menu.includes("registerHistoryDismiss('suite-settings-menu', () => close(true))"),
        true,
        'opening the settings menu registers the Escape-equivalent close(true)',
    );
    assert.equal(
        menu.includes("unregisterHistoryDismiss('suite-settings-menu')"),
        true,
        'the settings menu close() funnel unregisters the guard',
    );
});

test('paired popstate/hashchange suppression stays popstate-only in the launcher router', () => {
    assert.equal(
        routerSrc.includes("event?.type === 'popstate' && handleHistoryPop(event)"),
        true,
        'router consults the guard on popstate only, never on genuine hashchange traversals',
    );
    assert.equal(
        routerSrc.includes('window.location.href === guardedPopHref'),
        true,
        'only the hashchange paired with a consumed pop at the same href is suppressed, exactly once',
    );
});
