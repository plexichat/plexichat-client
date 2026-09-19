// @ts-check
const { test, expect } = require('@playwright/test');
const { authenticateWithMocks } = require('./helpers.cjs');

// Behavioral tests for the redesigned UI system. These assert against REAL
// computed styles and interactions in Chromium — hover states, focus rings,
// theme token flips, and animation behavior — not against CSS source text.
//
// Verified behaviors:
//  - messages render as flat, borderless rows (no box-per-message look)
//  - hovering a message row raises a visible hover background
//  - the composer is one squircle field that shows a focus ring when active
//  - accent-dependent tokens flip correctly when the color theme changes
//  - prefers-reduced-motion collapses transitions to near-instant

/**
 * Standard fixture: one server, one channel, a two-message burst from one
 * author plus a message from another author (so both grouping states exist).
 */
async function setupChat(page, { messagingSettings } = {}) {
    const now = Date.now();
    const { session } = await authenticateWithMocks(page, {
        api: {
            // The shared helper defaults compact_messages_enabled to false;
            // grouping tests opt in explicitly.
            messagingSettings: messagingSettings ?? { read_receipts_enabled: true, typing_indicators_enabled: true, compact_messages_enabled: false },
            servers: [
                { id: 'server-1', name: 'Playwright HQ', owner_id: 'pw-user' },
            ],
            channelsByServer: {
                'server-1': [
                    { id: 'channel-1', server_id: 'server-1', name: 'general', channel_type: 'text' },
                ],
            },
            membersByServer: {
                'server-1': [
                    { id: 'pw-user', user_id: 'pw-user', username: 'playwright', roles: [], presence: { status: 'online' } },
                    { id: 'friend-1', user_id: 'friend-1', username: 'teammate', roles: [], presence: { status: 'online' } },
                ],
            },
            messagesByChannel: {
                'channel-1': [
                    { id: 'msg-1', channel_id: 'channel-1', author_id: 'friend-1', author_username: 'teammate', content: 'first message', created_at: now - 60_000, edited_at: null, reactions: [] },
                    { id: 'msg-2', channel_id: 'channel-1', author_id: 'friend-1', author_username: 'teammate', content: 'second message', created_at: now - 30_000, edited_at: null, reactions: [] },
                    { id: 'msg-3', channel_id: 'channel-1', author_id: 'pw-user', author_username: 'playwright', content: 'third message', created_at: now, edited_at: null, reactions: [] },
                ],
            },
        },
    });
    expect(session.status).toBe(200);

    await page.goto('/app/servers/server-1/channels/channel-1');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 15000 });
    await expect(page.locator('.message')).toHaveCount(3);
}

test('messages render as flat rows without per-message boxes', async ({ page }) => {
    await setupChat(page);

    const styles = await page.evaluate(() => {
        const row = document.querySelector('.message');
        const computed = getComputedStyle(row);
        return {
            borderTopWidth: computed.borderTopWidth,
            borderBottomWidth: computed.borderBottomWidth,
            borderTopLeftRadius: computed.borderTopLeftRadius,
            borderBottomRightRadius: computed.borderBottomRightRadius,
            bg: computed.backgroundColor,
        };
    });

    expect(styles.borderTopWidth).toBe('0px');
    expect(styles.borderBottomWidth).toBe('0px');
    expect(styles.borderTopLeftRadius).toBe('0px');
    expect(styles.borderBottomRightRadius).not.toBe('0px');
    expect(styles.bg).toBe('rgba(0, 0, 0, 0)');
});

test('grouped messages from one author form a collapsed visual group', async ({ page }) => {
    await setupChat(page, { messagingSettings: { read_receipts_enabled: true, typing_indicators_enabled: true, compact_messages_enabled: true } });

    const grouping = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.message')];
        return rows.map((row) => ({
            compact: row.classList.contains('message-compact'),
            top: row.getBoundingClientRect().top,
            bottom: row.getBoundingClientRect().bottom,
        }));
    });

    expect(grouping[0].compact).toBe(false);
    expect(grouping[1].compact).toBe(true);
    expect(grouping[2].compact).toBe(false);

    // The gap between grouped rows must be far smaller than between groups.
    const gapWithinGroup = grouping[1].top - grouping[0].bottom;
    const gapBetweenGroups = grouping[2].top - grouping[1].bottom;
    expect(gapBetweenGroups).toBeGreaterThan(gapWithinGroup);
});

test('hovering a message row raises a visible background tint', async ({ page, isMobile }) => {
    // Touch contexts never enter a CSS :hover state — this is a desktop-only interaction.
    test.skip(isMobile, ':hover tint is a pointer-device interaction');
    await setupChat(page);

    const row = page.locator('.message').first();
    await page.mouse.move(0, 300); // park the pointer away from the list
    await page.waitForTimeout(200); // let any hover state settle
    const before = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
    await row.hover();
    // The row transitions `background`, so getComputedStyle reports the
    // *animated* value. A fixed sleep means reading whatever the transition
    // happens to have reached by then, which is not the same instant in every
    // engine: WebKit under load still reported the transparent start value
    // after 200ms, while Chromium had already advanced. Poll the real
    // assertion instead of trusting a sleep margin.
    let after = before;
    await expect(async () => {
        after = await row.evaluate((el) => getComputedStyle(el).backgroundColor);
        expect(after).not.toBe(before);
    }).toPass({ timeout: 5000 });
    expect(after).not.toBe('rgba(0, 0, 0, 0)');
    // Hover tints are semi-transparent overlays by design, never opaque fills.
    const alpha = after.replace(/^rgba?\(([^)]+)\)$/, '$1').split(',').map(Number);
    expect(alpha.length).toBe(4);
    expect(alpha[3]).toBeGreaterThan(0);
    expect(alpha[3]).toBeLessThan(0.5);
});

test('message hover actions pop in with the spring animation', async ({ page, isMobile }) => {
    // Touch contexts never enter a CSS :hover state — this is a desktop-only interaction.
    test.skip(isMobile, ':hover actions are a pointer-device interaction');
    await setupChat(page);

    const actions = page.locator('.message').first().locator('.message-actions');
    await expect(actions).toBeHidden();
    await page.locator('.message').first().hover();
    await expect(actions).toBeVisible();

    // Spring keyframes must actually be applied while visible.
    const animationName = await actions.evaluate((el) => getComputedStyle(el).animationName);
    expect(animationName).toBe('actions-pop');
});

test('avatar is a squircle, not a circle or raw square', async ({ page }) => {
    await setupChat(page);

    const radii = await page.locator('.message-avatar').first().evaluate((el) => {
        const c = getComputedStyle(el);
        return { tl: c.borderTopLeftRadius, tr: c.borderTopRightRadius, size: c.width };
    });

    expect(radii.tl).toBe(radii.tr);
    const px = parseFloat(radii.tl);
    const size = parseFloat(radii.size);
    expect(px).toBeGreaterThan(0);
    expect(px).toBeLessThan(size / 2);
});

test('composer is a single field that shows a focus ring on focus', async ({ page }) => {
    await setupChat(page);

    const composer = page.locator('.composer');
    const idle = await composer.evaluate((el) => {
        const c = getComputedStyle(el);
        return { radius: c.borderTopLeftRadius, border: c.borderTopWidth, shadow: c.boxShadow };
    });
    expect(idle.radius).not.toBe('0px');
    expect(idle.border).toBe('1px');

    await page.locator('#message-input').click();
    await expect(page.locator('#message-input')).toBeFocused();
    const focused = await composer.evaluate((el) => {
        const c = getComputedStyle(el);
        return { shadow: c.boxShadow, borderColor: c.borderTopColor };
    });
    expect(focused.shadow).not.toBe(idle.shadow);
    expect(focused.shadow).not.toBe('none');
});

test('composer toolbar has no separator line (single-field design)', async ({ page }) => {
    await setupChat(page);

    const hasTopBorder = await page.locator('.composer-toolbar').evaluate((el) => {
        const c = getComputedStyle(el);
        return c.borderTopWidth !== '0px' && c.borderTopStyle !== 'none';
    });
    expect(hasTopBorder).toBe(false);
});

test('channel items highlight with a tinted pill and accent icon when active', async ({ page }) => {
    await setupChat(page);

    const active = page.locator('.channel-item.active').first();
    await expect(active).toBeVisible();
    const readActive = () => active.evaluate((el) => {
        const bg = getComputedStyle(el).backgroundColor;
        const parts = bg.replace(/^rgba?\(([^)]+)\)$/, '$1').split(',').map(Number);
        // Probe element resolves --accent in the same computed format as the
        // icon's color, so the comparison works for rgb/oklch/color-mix alike.
        const probe = document.createElement('span');
        probe.style.color = 'var(--accent)';
        document.body.appendChild(probe);
        const accentComputed = getComputedStyle(probe).color;
        probe.remove();
        const icon = el.querySelector('svg, i');
        return {
            bg,
            bgAlpha: parts[3] ?? 1,
            iconColor: icon ? getComputedStyle(icon).color : null,
            accentComputed,
        };
    });
    // The active pill fades in through the row's own background transition, so
    // a read taken straight after toBeVisible() can still see the transparent
    // start value (this flaked on WebKit). Poll until the tint has landed.
    let result = await readActive();
    await expect(async () => {
        result = await readActive();
        expect(result.bg).not.toBe('rgba(0, 0, 0, 0)');
    }).toPass({ timeout: 5000 });
    // Active pill is an accent tint: non-transparent, semi-transparent fill.
    expect(result.bgAlpha).toBeGreaterThan(0);
    expect(result.bgAlpha).toBeLessThan(0.5);
    // The channel icon must take the accent color.
    expect(result.iconColor).toBeTruthy();
    expect(result.iconColor).toBe(result.accentComputed);
});

test('server icon morphs to a circle on hover', async ({ page, isMobile }) => {
    // Touch contexts never enter a CSS :hover state — this is a desktop-only interaction.
    test.skip(isMobile, ':hover morph is a pointer-device interaction');
    await setupChat(page);

    // The add-server item is never in the active state, so the hover morph
    // cannot be masked by active-state styling.
    const item = page.locator('#add-server-btn');
    const before = parseFloat(await item.evaluate((el) => getComputedStyle(el).borderRadius));
    await item.hover();
    // The radius morphs over ~420ms, so a 450ms sleep left 30ms of margin and
    // read a mid-transition value whenever the engine ran late (this test
    // flaked on WebKit). Poll until the morph actually lands, then assert the
    // target: the full circle (--radius-full), not just "different".
    let after = before;
    await expect(async () => {
        after = parseFloat(await item.evaluate((el) => getComputedStyle(el).borderRadius));
        const size = parseFloat(await item.evaluate((el) => getComputedStyle(el).width));
        expect(after).toBeGreaterThan(before);
        expect(after).toBeGreaterThanOrEqual(size / 2);
    }).toPass({ timeout: 5000 });
});

test('surface tokens flip when the color theme changes, accent stays pinned', async ({ page }) => {
    await setupChat(page);

    const tokens = await page.evaluate(async () => {
        const read = () => {
            const rootStyle = getComputedStyle(document.documentElement);
            return {
                bgPrimary: rootStyle.getPropertyValue('--bg-primary').trim(),
                // theme-init.js applyAccentVariables() pins the runtime accent
                // as an inline style on <html>, overriding every theme block.
                inlineAccent: document.documentElement.style.getPropertyValue('--accent-rgb').trim(),
            };
        };
        const before = read();
        document.documentElement.setAttribute('data-theme', 'light');
        const after = read();
        document.documentElement.setAttribute('data-theme', 'dark');
        return { before, after };
    });

    expect(tokens.before.bgPrimary).toBeTruthy();
    expect(tokens.after.bgPrimary).toBeTruthy();
    expect(tokens.after.bgPrimary.toLowerCase()).not.toBe(tokens.before.bgPrimary.toLowerCase());
    // The runtime accent override is a deliberate product behavior; pin it so
    // a future refactor that silently drops it is caught here.
    expect(tokens.before.inlineAccent).toMatch(/^\d+, \d+, \d+$/);
});

test('light theme inverts hover tints to black overlays', async ({ page }) => {
    await setupChat(page);

    const { dark, light } = await page.evaluate(async () => {
        const read = () => getComputedStyle(document.documentElement).getPropertyValue('--surface-hover').trim();
        const before = read();
        document.documentElement.setAttribute('data-theme', 'light');
        const after = read();
        document.documentElement.setAttribute('data-theme', 'dark');
        return { dark: before, light: after };
    });

    expect(light.toLowerCase()).toContain('0 0 0');
    expect(light.toLowerCase()).not.toBe(dark.toLowerCase());
});

test('prefers-reduced-motion collapses transitions', async ({ page }) => {
    await authenticateWithMocks(page, { api: { servers: [], relationships: [] } });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/app');
    await page.waitForFunction(() => window.PLEXICHAT_APP_BOOTSTRAPPED === true, null, { timeout: 10000 });

    const transitionDuration = await page.locator('.btn').first()
        .evaluate((el) => getComputedStyle(el).transitionDuration);
    const durations = transitionDuration.split(',').map((d) => parseFloat(d));
    expect(durations.length).toBeGreaterThan(0);
    expect(durations.every((d) => d < 0.05)).toBe(true);
});
