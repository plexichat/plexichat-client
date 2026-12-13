/**
 * Mobile drawers / servers sheet dismiss on the browser Back gesture.
 *
 * On mobile the sidebars and the servers sheet are overlays, and Escape,
 * backdrop taps and swipes already close them. Back used to navigate the
 * channel behind the panel instead. mobile.js now mirrors the open state into
 * ui/history-dismiss.js, and the shell's popstate replay asks the same guard
 * before restoring a server/channel.
 *
 * Scalar/attribute assertions only -- no happy-dom DOM deep-diff.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Window } from 'happy-dom';

const MARKER = '__pcxHistoryDismiss';

test('Back closes an open mobile sidebar and does not navigate again', async () => {
    const window = new Window({ url: 'https://example.test/app' });
    globalThis.window = window;
    globalThis.document = window.document;

    const entries = [{ state: { server: 's1', channel: 'c1' } }];
    let index = 0;
    let backCalls = 0;
    Object.defineProperty(window.history, 'state', {
        configurable: true,
        get: () => entries[index].state,
    });
    window.history.pushState = (state) => {
        entries.splice(index + 1);
        entries.push({ state });
        index = entries.length - 1;
    };
    window.history.back = () => {
        backCalls += 1;
        if (index > 0) index -= 1;
    };

    document.body.innerHTML = `
        <aside class="server-sidebar"></aside>
        <aside class="channel-sidebar"><button type="button">Channels</button></aside>
        <aside class="members-sidebar"></aside>
        <div class="mobile-overlay"></div>
        <button id="mobile-menu-btn" type="button"></button>
        <button id="mobile-members-btn" type="button"></button>
    `;

    await import('../../src/js/mobile.js');
    const mobile = window.MobileManager;
    mobile.isMobile = true;
    mobile._setupHistoryDismiss();

    const dispatchPop = () => {
        window.dispatchEvent(new window.PopStateEvent('popstate', {
            state: entries[index].state,
        }));
    };

    // Open: one marker entry carrying the routing state.
    mobile.openChannelSidebar();
    assert.equal(entries.length, 2, 'opening pushes one marker entry');
    assert.notEqual(entries[1].state[MARKER], undefined, 'the entry is tagged');
    assert.equal(entries[1].state.server, 's1', 'server state is preserved');
    assert.equal(entries[1].state.channel, 'c1', 'channel state is preserved');
    assert.equal(
        document.querySelector('.channel-sidebar').classList.contains('open'),
        true,
    );

    // Back: the marker is popped, the drawer closes, no extra back() is made.
    index -= 1;
    dispatchPop();
    assert.equal(
        document.querySelector('.channel-sidebar').classList.contains('open'),
        false,
        'Back closes the sidebar',
    );
    assert.equal(document.body.classList.contains('sidebar-open'), false);
    assert.equal(backCalls, 0, 'the user Back is not answered with another back()');

    // Open again, then close through the UI: the marker entry is popped.
    mobile.openMembersSidebar();
    assert.equal(entries.length, 2, 'reopening pushes a fresh marker');
    mobile.closeAllSidebars({ restoreFocus: true });
    assert.equal(backCalls, 1, 'UI close pops the marker');
    dispatchPop();
    assert.equal(backCalls, 1, 'the cleanup pop does not bounce back again');
});

test('the shell asks the history guard before replaying server/channel state', () => {
    const shell = fs.readFileSync(
        new URL('../../src/js/app/listeners-shell.js', import.meta.url),
        'utf8',
    );
    assert.match(shell, /import\s*\{\s*handleHistoryPop\s*\}\s*from\s*['"]\.\.\/ui\/history-dismiss\.js['"]/);
    assert.match(shell, /if \(handleHistoryPop\(e\)\) return;/);
    assert.ok(
        shell.indexOf('handleHistoryPop(e)') < shell.indexOf('boundedHistoryValue(e.state?.server)'),
        'the guard runs before the channel replay',
    );
});

test('mobile open/close paths stay wired to the history guard', () => {
    const mobile = fs.readFileSync(
        new URL('../../src/js/mobile.js', import.meta.url),
        'utf8',
    );
    assert.match(mobile, /this\._setupHistoryDismiss\(\);/);
    assert.match(mobile, /registerHistoryDismiss\('mobile-overlay'/);
    assert.match(
        mobile,
        /closeAllSidebars\(\{ restoreFocus = false \} = \{\}\) \{[\s\S]*?this\._syncHistoryDismiss\(\);/,
        'every sidebar close path mirrors the state',
    );
    assert.match(
        mobile,
        /closeMobileServersSheet\(\) \{[\s\S]*?this\._syncHistoryDismiss\(\);/,
        'closing the servers sheet mirrors the state',
    );
});
