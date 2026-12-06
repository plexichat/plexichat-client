// Temporary: verify mobile workspace-mode scroll behavior at 390x568.
// Closes the reviewer notice about sticky header / content-overflow
// interaction (x hidden, y auto; shell overflow hidden; no body scroll).
const { chromium } = require('playwright');

(async () => {
    const port = process.env.PLAYWRIGHT_TEST_PORT || '5173';
    const browser = await chromium.launch({
        args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--disable-dev-shm-usage', '--disable-gpu'],
    });
    const context = await browser.newContext({ viewport: { width: 390, height: 568 } });
    const page = await context.newPage();

    await page.addInitScript(() => {
        class MockWebSocket {
            constructor() { this.readyState = MockWebSocket.CLOSED; }
            addEventListener() {}
            removeEventListener() {}
            send() {}
            close() { this.readyState = MockWebSocket.CLOSED; }
        }
        Object.defineProperty(window, 'WebSocket', { configurable: true, writable: true, value: MockWebSocket });
    });
    await page.addInitScript((payload) => {
        localStorage.setItem('plexichat_server_url', payload.server);
        sessionStorage.setItem('plexichat_api_access_token', payload.token);
    }, { server: 'https://example.com', token: 'pw-token' });

    const fixtures = {
        user: { id: 'pw-user', username: 'playwright' },
        sumWorkbooks: [{ id: 'workbook-1', title: 'Revenue model', scope: 'personal', current_revision: 4, sheets: [{ id: 'sheet-1', name: 'Sheet 1', position: 0 }] }],
    };
    await page.route('**/*', async (route) => {
        const request = route.request();
        if (!request.url().startsWith('https://example.com/')) return route.continue();
        const url = new URL(request.url());
        const p = url.pathname.replace(/^\/api\/v1/, '');
        const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
        if (p === '/auth/login' && request.method() === 'POST') return json({ token: 'pw-token', user: fixtures.user });
        if (p === '/users/@me' && request.method() === 'GET') return json(fixtures.user);
        if (p === '/capabilities' && request.method() === 'GET') return json({ version: 'playwright', features: [], avatars: { default_colors: ['#4ade80'] } });
        if (p === '/suite/apps' && request.method() === 'GET') return json({ schemaVersion: 1, apps: [{ id: 'plexisum', label: 'PlexiSum', icon: 'ph-table', color: 'sum', availability: 'available', artifactTypes: ['sum'] }] });
        if (p === '/suite/sum/workbooks' && request.method() === 'GET') return json({ items: fixtures.sumWorkbooks, total: 1, has_more: false });
        if (/^\/suite\/sum\/workbooks\/workbook-1$/.test(p) && request.method() === 'GET') return json({ ...fixtures.sumWorkbooks[0] });
        if (/^\/suite\/sum\/workbooks\/workbook-1\/sheets\/sheet-1\/viewport$/.test(p) && request.method() === 'GET') {
            return json({ revision: 4, cells: [], row_count: 50, column_count: 12, has_more: false, can_edit: true, read_only_ranges: [], freeze: { freeze_rows: 0, freeze_columns: 0 }, validations: [], conditional_formats: [], comments: [], filters: [], hidden_rows: [] });
        }
        if (/\/workbooks\/workbook-1\/presence$/.test(p)) return json({ users: [] });
        if (/\/workbooks\/workbook-1\/sheets\/sheet-1\/operations$/.test(p) && request.method() === 'POST') return json({ revision: 5 });
        return json({ success: true });
    });

    await page.goto(`http://127.0.0.1:${port}/app.html#app=plexisum&workbook=workbook-1`);
    await page.waitForSelector('.plexisum-univer-host canvas', { timeout: 45000 });
    await page.waitForTimeout(2500);

    const state = await page.evaluate(() => {
        const content = document.querySelector('.plexisuite-content');
        const header = document.querySelector('.plexisuite-header');
        const host = document.querySelector('.plexisum-univer-host');
        const style = (el) => (el ? getComputedStyle(el) : null);
        return {
            shellOverflow: style(document.querySelector('.plexisuite-shell'))?.overflow,
            contentOverflowY: style(content)?.overflowY,
            contentOverflowX: style(content)?.overflowX,
            contentScrollable: content ? content.scrollHeight > content.clientHeight : null,
            contentClientH: content ? Math.round(content.clientHeight) : null,
            contentScrollH: content ? Math.round(content.scrollHeight) : null,
            headerPosition: style(header)?.position,
            hostH: host ? Math.round(host.getBoundingClientRect().height) : null,
            docScrollable: document.documentElement.scrollHeight > document.documentElement.clientHeight,
        };
    });
    console.log('MOBILE_SCROLL ' + JSON.stringify(state, null, 2));

    const scroll = await page.evaluate(() => {
        const content = document.querySelector('.plexisuite-content');
        if (!content) return null;
        content.scrollTop = content.scrollHeight;
        return { scrolled: content.scrollTop, max: content.scrollHeight - content.clientHeight };
    });
    console.log('SCROLL_ATTEMPT ' + JSON.stringify(scroll));
    await browser.close();
})().catch((error) => {
    console.error('FAILED', error.message);
    process.exit(1);
});
