import {
    getSuiteActivity,
    getSuiteApps,
    getSuitePinnedItems,
    getSuiteRecentItems,
    getSuiteSharedItems,
    searchSuite,
} from '../api/suite.js';
import {
    createArtifact,
    getArtifact,
    getArtifacts,
} from '../api/artifacts.js';
import {
    createStashCollection,
    createStashDownloadTicket,
    createStashItem,
    deleteStashItem,
    getStashCollections,
    getStashItem,
    getStashItems,
    pinStashItem,
    redeemStashDownloadTicket,
    uploadStashFile,
} from '../api/stash.js';
import {
    createSumWorkbook,
    createSumWorkbookFromTemplate,
    downloadSumWorkbookFile,
    getSumWorkbook,
    getSumWorkbooks,
    pinSumWorkbook,
} from '../api/sum.js';
import { mountSumWorkspace } from './apps/plexisum/workspace.js';
import { mountStashWorkspace } from './apps/plexistash/workspace.js';
import { openFilePickerUpload } from './apps/plexistash/upload.js';
import {
    downloadStashItem,
    openStashViewer,
} from './apps/plexistash/viewer.js';
import { mountArtifactWorkspace } from './shared/artifact-workspace.js';
import {
    createStashCardPreview,
    createStashFileTypePreview,
    createThumbnailResolver,
    getStashViewMode,
    hydrateStashStorage,
    setStashViewMode,
    stashItemMetaLine,
    renderStashDashboard,
    STASH_HOME_SCOPES,
} from './apps/plexistash/stash-home.js';
import { mountLocalPlexisum } from './apps/plexisum/local-viewer.js';
import { artifactAppManifest } from './apps/artifact-apps.js';
import { hideElementLoading, showElementLoading } from '../ui/dom-loading.js';
import {
    PLEXISUITE_APP_MANIFESTS,
    getSuiteAppManifest,
} from './registry/app-manifests.js';
import {
    currentChatContext,
    parseSuiteHash,
    suiteHash,
    suiteHomeHash,
} from './shared/navigation.js';
import { createDebounceGate, filterByText } from './shared/search.js';

// Capture the first validated Suite hash before the chat bootstrap can update
// history while its authenticated state is loading. The value is only used as
// an initial-route fallback; subsequent browser navigation always uses the URL.
const initialSuiteHash = typeof window !== 'undefined'
    ? (window.PLEXISUITE_INITIAL_HASH || window.location.hash)
    : '';


// Apps whose homes are backed by the artifact listing endpoint. Each of these
// has its own document list, templates, search, and legacy modal editor
// adapter (window.openPlexiscribe / openPlexiscript / openWhiteboard).
const ARTIFACT_DOMAIN_APPS = ['plexiscribe', 'plexiscript', 'plexiboard'];
const DOMAIN_SEARCH_APPS = ['plexistash', 'plexisum', ...ARTIFACT_DOMAIN_APPS];

function artifactTypeForApp(appId) {
    if (appId === 'plexiboard') return 'whiteboard';
    if (appId === 'plexiscript') return 'plexiscript';
    return 'plexiscribe';
}

function artifactIconForApp(appId) {
    if (appId === 'plexiscript') return 'code';
    if (appId === 'plexiboard') return 'chalkboard';
    return 'notebook';
}

function appLabelFor(appId) {
    return getSuiteAppManifest(appId)?.label || appId;
}

const RECENT_TITLES = {
    plexiscribe: 'Documents',
    plexiscript: 'Files',
    plexiboard: 'Boards',
    plexistash: 'Items',
    plexisum: 'Workbooks',
};

const APP_HERO_COPY = {
    plexiscribe: {
        kicker: 'Writing workspace',
        detail: 'Write long-form documents, notes, and plans. Create a new document or start from a template.',
    },
    plexiscript: {
        kicker: 'Code workspace',
        detail: 'Edit scripts and snippets with syntax-aware editing. Open a file or start from a template.',
    },
    plexiboard: {
        kicker: 'Visual workspace',
        detail: 'Sketch, plan, and collaborate on an infinite canvas. Create a board or start from a template.',
    },
};

const STATUS_TONES = {
    completed: 'success',
    live: 'success',
    published: 'success',
    draft: 'warning',
    archived: 'muted',
    deleted: 'danger',
};

function statusTone(status) {
    return STATUS_TONES[String(status || '').toLowerCase()] || 'muted';
}

// Build a canonical plexiscribe template payload matching the editor's own
// create flow (``payload.document`` = serialized JSON whose parsed value has
// ``document.content_html``). This is what makes template documents open in
// the editor with their starter HTML instead of a blank page.
function scribeTemplatePayload(contentHtml) {
    return {
        document: JSON.stringify({
            version: 1,
            created_at: Date.now(),
            metadata: { author_id: '', author_name: '', word_count: 0 },
            document: { content_html: contentHtml },
            media: [],
        }),
    };
}

// Build a canonical plexiscript template payload matching ``serializeToPayload``
// in plexiscript.js (``payload.source`` = serialized editor metadata).
function scriptTemplatePayload({ language, filename, content, theme = 'plexidark', tabSize = 4, fontSize = 13, wordWrap = false }) {
    return {
        source: JSON.stringify({
            version: 1,
            language,
            filename,
            content,
            theme,
            tab_size: tabSize,
            font_size: fontSize,
            word_wrap: wordWrap,
        }),
        language,
        content,
    };
}

// Starter content per app, keyed by app id. Payloads match the editor formats
// produced by the legacy create flows (plexiscribe.js / plexiscript.js /
// whiteboard.js) so a template artifact opens directly in the editor.
const ARTIFACT_TEMPLATES = {
    plexiscribe: [
        {
            id: 'scribe-meeting-notes',
            title: 'Meeting notes',
            icon: 'notepad',
            summary: 'Agenda, decisions, and action items',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Meeting notes</h1><h2>Agenda</h2><ul><li>Item one</li><li>Item two</li></ul><h2>Decisions</h2><ul><li>Decision one</li></ul><h2>Action items</h2><ul><li>[ ] Owner — task</li></ul>'),
        },
        {
            id: 'scribe-project-brief',
            title: 'Project brief',
            icon: 'target',
            summary: 'Context, goals, scope, and milestones',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Project brief</h1><h2>Context</h2><p>Why this project exists.</p><h2>Goals</h2><ul><li>Goal one</li></ul><h2>Scope</h2><p>What is in and out of scope.</p><h2>Milestones</h2><ul><li>Milestone one</li></ul>'),
        },
        {
            id: 'scribe-daily-log',
            title: 'Daily log',
            icon: 'calendar-blank',
            summary: 'Highlights, blockers, and next steps',
            artifactType: 'plexiscribe',
            buildPayload: () => scribeTemplatePayload('<h1>Daily log</h1><h2>Highlights</h2><ul><li>What went well</li></ul><h2>Blockers</h2><ul><li>What is stuck</li></ul><h2>Next steps</h2><ul><li>What is next</li></ul>'),
        },
    ],
    plexiscript: [
        {
            id: 'script-hello-js',
            title: 'JavaScript starter',
            icon: 'code',
            summary: 'A friendly console script',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'javascript',
                filename: 'main.js',
                content: '// Welcome to Script\n// Edit this file and run it with the Run button.\n\nconst greeting = "Hello, PlexiSuite!";\nconsole.log(greeting);\n',
            }),
        },
        {
            id: 'script-python',
            title: 'Python starter',
            icon: 'terminal-window',
            summary: 'A minimal Python script',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'python',
                filename: 'main.py',
                content: '#!/usr/bin/env python3\n# Welcome to Script\n\nname = "PlexiSuite"\nprint(f"Hello, {name}!")\n',
            }),
        },
        {
            id: 'script-sql',
            title: 'SQL query',
            icon: 'database',
            summary: 'A read-only query starter',
            artifactType: 'plexiscript',
            buildPayload: () => scriptTemplatePayload({
                language: 'sql',
                filename: 'query.sql',
                content: '-- Welcome to Script\n-- Write a read-only query, then share it with your team.\n\nSELECT *\nFROM users\nORDER BY created_at DESC\nLIMIT 25;\n',
            }),
        },
    ],
    plexiboard: [
        {
            id: 'board-brainstorm',
            title: 'Brainstorm canvas',
            icon: 'chalkboard',
            summary: 'A free canvas for ideas',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
        {
            id: 'board-retro',
            title: 'Retro board',
            icon: 'arrow-counter-clockwise',
            summary: 'What went well, what to improve',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
        {
            id: 'board-roadmap',
            title: 'Roadmap planning',
            icon: 'map-trifold',
            summary: 'Milestones and delivery lanes',
            artifactType: 'whiteboard',
            buildPayload: () => ({
                board: JSON.stringify({
                    version: 2,
                    updated_at: Date.now(),
                    metadata: { author_id: '', author_name: '', participant_count: 1, tools_used: ['pen'] },
                    canvas: { width: 800, height: 600, background: '#1a1a2e', grid: { enabled: true, size: 20 } },
                    strokes: [],
                    text_elements: [],
                    shapes: [],
                    layers: [{ id: 'layer-1', name: 'Layer 1', visible: true, locked: false, z: 0 }],
                    snapshot_png: null,
                }),
            }),
        },
    ],
};


const state = {
    apps: [],
    recent: [],
    feeds: { pinned: [], shared: [], activity: [] },
    activeAppId: null,
    initialized: false,
    stash: { items: [], total: 0, hasMore: false },
    stashViewMode: getStashViewMode(),
    stashSort: 'modified',
    stashSelection: new Set(),
    stashFilter: { scope: '', pinned: false, collectionId: null, serverId: '' },
    stashCollections: [],
    sum: { items: [], total: 0, hasMore: false },
    artifactItems: { plexiscribe: [], plexiscript: [], plexiboard: [] },
    artifactPages: {
        plexiscribe: { offset: 0, total: 0, hasMore: false },
        plexiscript: { offset: 0, total: 0, hasMore: false },
        plexiboard: { offset: 0, total: 0, hasMore: false },
    },
    domainLoadSeq: 0,
    suiteDataPromise: null,
    routeGeneration: 0,
    searchRequestSeq: 0,
    switcherPreviousFocus: null,
};

// Keystroke debouncing for the shared suite search box (one implementation
// from src/js/suite/shared/search.js, previously re-implemented per branch).
const searchGate = createDebounceGate();

function elements() {
    return {
        shell: document.getElementById('plexisuite-shell'),
        chat: document.querySelector('.main-content'),
        launcherButton: document.getElementById('plexisuite-home-btn'),
        switcherButton: document.getElementById('plexisuite-switcher-btn'),
        switcher: document.getElementById('plexisuite-switcher'),
        content: document.getElementById('plexisuite-content'),
        hero: document.getElementById('plexisuite-hero'),
        title: document.getElementById('plexisuite-title'),
        subtitle: document.getElementById('plexisuite-subtitle'),
        breadcrumb: document.getElementById('plexisuite-breadcrumb'),
        appGrid: document.getElementById('plexisuite-app-grid'),
        appStatus: document.getElementById('plexisuite-app-status'),
        jumpSection: document.getElementById('plexisuite-jump-section'),
        jumpGrid: document.getElementById('plexisuite-jump-grid'),
        jumpStatus: document.getElementById('plexisuite-jump-status'),
        recentGrid: document.getElementById('plexisuite-recent-grid'),
        recentSection: document.getElementById('plexisuite-recent-section'),
        recentTitle: document.getElementById('plexisuite-recent-title'),
        recentStatus: document.getElementById('plexisuite-recent-status'),
        search: document.getElementById('plexisuite-search'),
        createButton: document.getElementById('plexisuite-create-btn'),
        pinnedGrid: document.getElementById('plexisuite-pinned-grid'),
        pinnedStatus: document.getElementById('plexisuite-pinned-status'),
        sharedGrid: document.getElementById('plexisuite-shared-grid'),
        sharedStatus: document.getElementById('plexisuite-shared-status'),
        activityGrid: document.getElementById('plexisuite-activity-grid'),
        activityStatus: document.getElementById('plexisuite-activity-status'),
    };
}

/**
 * Update the breadcrumb navigation to reflect the current location.
 * @param {Array<{label: string, action?: Function}>} items - Breadcrumb items
 */
function updateBreadcrumb(items = []) {
    const { breadcrumb } = elements();
    if (!breadcrumb) return;
    const list = breadcrumb.querySelector('.plexisuite-breadcrumb-list');
    if (!list) return;
    list.innerHTML = '';
    // Always start with Suite home
    const homeItem = document.createElement('li');
    homeItem.className = 'plexisuite-breadcrumb-item';
    const homeLink = document.createElement('a');
    homeLink.href = '#home';
    homeLink.className = 'plexisuite-breadcrumb-link';
    homeLink.textContent = 'Suite';
    homeLink.addEventListener('click', (e) => {
        e.preventDefault();
        openSuiteHome();
    });
    homeItem.appendChild(homeLink);
    list.appendChild(homeItem);
    // Add additional items
    for (const item of items) {
        const li = document.createElement('li');
        li.className = 'plexisuite-breadcrumb-item';
        if (item.action) {
            const link = document.createElement('a');
            link.href = '#';
            link.className = 'plexisuite-breadcrumb-link';
            link.textContent = item.label;
            link.addEventListener('click', (e) => {
                e.preventDefault();
                item.action();
            });
            li.appendChild(link);
        } else {
            const span = document.createElement('span');
            span.className = 'plexisuite-breadcrumb-link is-current';
            span.textContent = item.label;
            li.appendChild(span);
        }
        list.appendChild(li);
    }
    breadcrumb.style.display = items.length > 0 ? '' : 'none';
}

function cancelSearchDebounce() {
    searchGate.cancel();
}

function setContainerLoading(container, loading, message) {
    if (!container) return;
    container.setAttribute('aria-busy', String(loading));
    if (loading) {
        showElementLoading(container, message);
    } else {
        hideElementLoading(container);
    }
}

let sumUniverWarm = false;

// Warm the lazy Univer renderer chunk so the first PlexiSum workbook open
// doesn't pay the code-split chunk load. Prefers idle time after the suite
// home renders, but a deep link straight into a plexisum workbook calls with
// `immediate` so the chunk starts loading during the domain-home fetch
// instead of waiting for idle. Fire-and-forget: if the prefetch fails
// (offline, blocked), the workspace's own dynamic import still loads the
// chunk on demand.
function warmSumUniverChunk({ immediate = false } = {}) {
    if (sumUniverWarm || typeof document === 'undefined') return;
    const plexisum = state.apps.find((app) => app.id === 'plexisum');
    if (!plexisum || !isAppOpenable(plexisum)) return;
    sumUniverWarm = true;
    const load = () => {
        import('./apps/plexisum/univer-renderer.js')
            .then((module) => module.preloadUniverRenderer?.())
            .catch(() => {
                // Best-effort prefetch only.
            });
    };
    if (immediate) {
        load();
        return;
    }
    const schedule = window.requestIdleCallback || ((cb) => window.setTimeout(cb, 300));
    schedule(load);
}

function setStatus(element, message, role = 'status') {
    if (!element) return;
    element.textContent = message;
    element.setAttribute('role', role);
}

function normalizeApps(serverApps, offlineFallback = false) {
    const catalog = Array.isArray(serverApps) ? serverApps : [];
    const serverAppIds = new Set(catalog.map((app) => app?.id).filter(Boolean));
    const byId = new Map(
        PLEXISUITE_APP_MANIFESTS.map((manifest) => [manifest.id, { ...manifest }]),
    );

    for (const serverApp of catalog) {
        const local = byId.get(serverApp.id) || {};
        byId.set(serverApp.id, { ...local, ...serverApp });
    }

    return PLEXISUITE_APP_MANIFESTS.map((manifest) => {
        const app = byId.get(manifest.id) || { ...manifest };
        return {
            ...manifest,
            ...app,
            availability: app.availability || (
                offlineFallback
                    ? (
                        manifest.id === 'plexichat' || manifest.offlineReady === true
                            ? (manifest.id === 'plexichat' ? 'available' : 'offline')
                            : 'unavailable'
                    )
                    : (serverAppIds.has(manifest.id) ? 'available' : 'unavailable')
            ),
        };
    });
}

function safeIconName(icon) {
    const value = String(icon || 'squares-four').replace(/^ph-/, '');
    return /^[a-z0-9-]+$/.test(value) ? value : 'squares-four';
}

function createIcon(icon, className = '') {
    const element = document.createElement('i');
    element.className = `ph ph-${safeIconName(icon)}${className ? ` ${className}` : ''}`;
    element.setAttribute('aria-hidden', 'true');
    return element;
}

function appAvailabilityLabel(app) {
    if (app.availability === 'contract_only') return 'Backend contract in progress';
    if (app.availability === 'offline') return 'Using local app catalog';
    const state = app.capabilityState;
    // Evaluation mode is surfaced ONCE per surface by the suite-home notice
    // (see syncEvaluationNotice), not repeated under every app card.
    if (app.availability && app.availability !== 'available') {
        // Surface the server's reason (license vs config) instead of a bare
        // "Unavailable" so users and admins know what to do.
        if (state && state.message) return state.message;
        if (state && state.state === 'disabled_by_license') return 'Requires a license';
        if (state && state.state === 'disabled_by_config') return 'Disabled by server configuration';
        return 'Unavailable';
    }
    return app.id === 'plexichat' ? 'Core app' : 'Ready to explore';
}

function isEvaluationApp(app) {
    return app?.availability === 'evaluation'
        || app?.capabilityState?.state === 'evaluation';
}

/**
 * Render the evaluation-mode notice exactly once for the suite surface: a
 * single subtle line at the bottom of the suite content, shown only while at
 * least one app is running in evaluation mode. Replaces the per-card labels,
 * app descriptions, and banners that previously repeated this copy.
 */
function syncEvaluationNotice() {
    const content = document.getElementById('plexisuite-content');
    if (!content) return;
    let notice = document.getElementById('plexisuite-eval-note');
    const anyEvaluation = state.apps.some(isEvaluationApp);
    if (!anyEvaluation) {
        notice?.remove();
        return;
    }
    if (!notice) {
        notice = document.createElement('p');
        notice.id = 'plexisuite-eval-note';
        notice.className = 'plexisuite-eval-note';
        notice.setAttribute('role', 'note');
        content.appendChild(notice);
    }
    notice.textContent = 'Some apps are running in evaluation mode — content auto-expires.';
}

function isAppOpenable(app) {
    if (!app) return false;
    if (app.availability === 'available') return true;
    // Evaluation mode is usable (ephemeral), so it must open. The server
    // normally folds it into ``available``, but older/edge responses may still
    // surface ``evaluation`` directly.
    if (
        app.availability === 'evaluation' ||
        app.capabilityState?.state === 'evaluation'
    ) {
        return true;
    }
    // A server may report an offline-capable app, but that does not mean this
    // client has a usable local workspace. Keep that decision local and
    // explicit so Stash/Sum do not become clickable without their backend.
    const localManifest = getSuiteAppManifest(app.id);
    return app.availability === 'offline' && localManifest?.offlineReady === true;
}

function renderApps() {
    const { appGrid } = elements();
    if (!appGrid) return;
    appGrid.innerHTML = '';

    for (const app of state.apps) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `plexisuite-app-card suite-app-${safeIconName(app.color || 'default')}`;
        card.dataset.appId = app.id;
        card.setAttribute('aria-label', `Open ${app.label}`);
        if (app.availability === 'contract_only') {
            card.classList.add('is-contract-only');
        }
        if (!isAppOpenable(app)) {
            card.classList.add('is-unavailable');
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
            card.setAttribute('aria-label', `${app.label} is unavailable`);
        }

        const icon = document.createElement('span');
        icon.className = 'plexisuite-app-icon';
        icon.appendChild(createIcon(app.icon));
        card.appendChild(icon);

        const copy = document.createElement('span');
        copy.className = 'plexisuite-app-copy';
        const label = document.createElement('strong');
        label.textContent = app.label;
        const description = document.createElement('span');
        description.textContent = app.id === 'plexichat'
            ? 'Messages, channels, and collaboration'
            : appAvailabilityLabel(app);
        copy.append(label, description);
        card.appendChild(copy);

        const arrow = createIcon('arrow-up-right');
        arrow.className = 'ph ph-arrow-up-right plexisuite-app-arrow';
        card.appendChild(arrow);
        if (isAppOpenable(app)) {
            card.addEventListener('click', () => openAppHome(app.id));
        }
        appGrid.appendChild(card);
    }
    // One evaluation-mode notice for the whole surface instead of one label
    // per app card.
    syncEvaluationNotice();
}

function renderRecent(items = state.recent) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    recentGrid.classList.remove('plexisuite-workspace-grid', 'plexisuite-domain-grid');
    recentGrid.innerHTML = '';

    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-empty-state';
        empty.appendChild(createIcon('sparkle'));
        const heading = document.createElement('strong');
        heading.textContent = 'Your workspace is ready';
        const detail = document.createElement('span');
        detail.textContent = 'Create or open something to see it here.';
        empty.append(heading, detail);
        recentGrid.appendChild(empty);
        return;
    }

    for (const item of items) {
        const manifest = getSuiteAppManifest(item.appId) ||
            PLEXISUITE_APP_MANIFESTS.find((entry) => entry.artifactTypes.includes(item.artifactType));
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-recent-card';
        card.dataset.itemId = item.id || '';
        const recentApp = state.apps.find((app) => app.id === manifest?.id) || manifest;
        if (!isAppOpenable(recentApp)) {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
            card.setAttribute('aria-label', `${item.title || 'This item'} is unavailable`);
        } else {
            card.addEventListener('click', () => openAppHome(manifest.id, item));
        }

        const icon = document.createElement('span');
        icon.className = 'plexisuite-recent-icon';
        icon.appendChild(createIcon(manifest?.icon || 'file'));
        card.appendChild(icon);

        const copy = document.createElement('span');
        copy.className = 'plexisuite-recent-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled item';
        const summary = document.createElement('span');
        summary.textContent = item.summary || manifest?.label || 'PlexiSuite item';
        copy.append(title, summary);
        card.appendChild(copy);

        const status = document.createElement('span');
        status.className = 'plexisuite-recent-status';
        status.textContent = item.updatedAt ? new Date(item.updatedAt).toLocaleDateString() : '';
        card.appendChild(status);
        recentGrid.appendChild(card);
    }
}

function renderFeedItems(items, grid, status, emptyTitle, emptyDetail, icon = 'sparkle') {
    if (!grid) return;
    grid.innerHTML = '';
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-empty-state';
        empty.appendChild(createIcon(icon));
        const heading = document.createElement('strong');
        heading.textContent = emptyTitle;
        const detail = document.createElement('span');
        detail.textContent = emptyDetail;
        empty.append(heading, detail);
        grid.appendChild(empty);
        setStatus(status, 'Nothing yet');
        return;
    }

    for (const item of items) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-feed-card';
        card.dataset.itemId = item.id || '';
        const manifest = getSuiteAppManifest(item.appId);
        card.appendChild(createIcon(manifest?.icon || (item.artifactType === 'activity' ? 'pulse' : 'file')));
        const copy = document.createElement('span');
        copy.className = 'plexisuite-feed-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled item';
        const detail = document.createElement('span');
        detail.textContent = item.summary || manifest?.label || item.artifactType || 'PlexiSuite';
        copy.append(title, detail);
        card.appendChild(copy);
        const timestamp = document.createElement('time');
        timestamp.className = 'plexisuite-feed-time';
        const value = Number(item.updatedAt || item.createdAt);
        if (Number.isFinite(value) && value > 0) {
            timestamp.dateTime = new Date(value).toISOString();
            timestamp.textContent = new Date(value).toLocaleDateString();
        }
        card.appendChild(timestamp);
        if (manifest && isAppOpenable(state.apps.find((app) => app.id === manifest.id) || manifest)) {
            card.addEventListener('click', () => openAppHome(manifest.id, item));
        } else {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
        }
        grid.appendChild(card);
    }
    setStatus(status, `${items.length} item${items.length === 1 ? '' : 's'}`);
}

function setUniversalHomeVisible(visible) {
    const ui = elements();
    ui.appGrid?.closest('.plexisuite-section')?.classList.toggle('hidden', !visible);
    ui.jumpSection?.classList.toggle('hidden', !visible);
    // On the universal home, "Jump back in" replaces the generic recent
    // section; app homes still use the recent section for their own work.
    ui.recentSection?.classList.toggle('hidden', visible);
    document.getElementById('plexisuite-home-feeds')?.classList.toggle('hidden', !visible);
}

function renderJumpBackIn() {
    const ui = elements();
    const grid = ui.jumpGrid;
    if (!grid) return;
    grid.innerHTML = '';
    const items = Array.isArray(state.recent) ? state.recent.slice(0, 8) : [];
    setStatus(ui.jumpStatus, items.length ? `${items.length} recent` : 'Nothing yet');
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexisuite-jump-empty';
        empty.appendChild(createIcon('sparkle'));
        const copy = document.createElement('div');
        const title = document.createElement('strong');
        title.textContent = 'Your next idea starts here';
        const detail = document.createElement('span');
        detail.textContent = 'Open an app below or create something new.';
        copy.append(title, detail);
        empty.appendChild(copy);
        grid.appendChild(empty);
        return;
    }
    for (const item of items) {
        const manifest = getSuiteAppManifest(item.appId) ||
            PLEXISUITE_APP_MANIFESTS.find((entry) => entry.artifactTypes.includes(item.artifactType));
        if (!manifest) continue;
        const app = state.apps.find((entry) => entry.id === manifest.id) || manifest;
        const card = document.createElement('button');
        card.type = 'button';
        card.className = `plexisuite-jump-card suite-app-${manifest.color || manifest.id}`;
        card.dataset.itemId = item.id || '';
        if (!isAppOpenable(app)) {
            card.disabled = true;
            card.setAttribute('aria-disabled', 'true');
        } else {
            card.addEventListener('click', () => openAppHome(manifest.id, item));
        }
        const icon = document.createElement('span');
        icon.className = 'plexisuite-jump-icon';
        icon.appendChild(createIcon(manifest.icon || 'file'));
        const copy = document.createElement('span');
        copy.className = 'plexisuite-jump-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled';
        const detail = document.createElement('span');
        detail.textContent = item.summary || manifest.fullLabel || manifest.label;
        copy.append(title, detail);
        const meta = document.createElement('span');
        meta.className = 'plexisuite-jump-meta';
        meta.textContent = manifest.label;
        const stamp = document.createElement('time');
        const value = Number(item.updatedAt || item.createdAt);
        if (Number.isFinite(value) && value > 0) {
            stamp.dateTime = new Date(value).toISOString();
            stamp.textContent = new Date(value).toLocaleDateString();
        }
        meta.appendChild(stamp);
        card.append(icon, copy, meta);
        grid.appendChild(card);
    }
}

function renderUniversalFeeds() {
    const ui = elements();
    renderFeedItems(
        state.feeds.pinned,
        ui.pinnedGrid,
        ui.pinnedStatus,
        'Nothing pinned yet',
        'Pin an item from its app home to keep it close.',
        'push-pin',
    );
    renderFeedItems(
        state.feeds.shared,
        ui.sharedGrid,
        ui.sharedStatus,
        'Nothing shared with you yet',
        'Shared files, documents, and workbooks will appear here.',
        'users-three',
    );
    renderFeedItems(
        state.feeds.activity,
        ui.activityGrid,
        ui.activityStatus,
        'No Suite activity yet',
        'Changes and sharing activity will appear here.',
        'pulse',
    );
}

function renderFeedFailure(grid, status, message, retry) {
    renderError(grid, message, retry);
    setStatus(status, 'Unavailable', 'alert');
}

function filterDomainItems(appId, items, query) {
    return filterByText(items, query, [
        'title',
        'description',
        'item_type',
        'scope',
        'tags',
        'current_revision',
    ]);
}

function artifactScopeLabel(item) {
    const scope = item.scope || {};
    if (scope.serverId || scope.channelId || scope.conversationId) return 'shared';
    return 'personal';
}

function filterArtifactDomainItems(appId, items, query) {
    return filterByText(items, query, (item) => [
        item.title,
        item.summary,
        item.status,
        item.artifactType,
        artifactScopeLabel(item),
    ].join(' '));
}

// Close any open per-card Stash action menu when the user clicks elsewhere.
if (typeof document !== 'undefined') {
    document.addEventListener('click', () => {
        document.querySelectorAll('.plexistash-card-menu').forEach((menu) => { menu.hidden = true; });
        document.querySelectorAll('.plexistash-card-more[aria-expanded="true"]').forEach((button) => {
            button.setAttribute('aria-expanded', 'false');
        });
    });
}

// Permission-checked thumbnail URLs for image Stash items, cached by item id
// until their signed-URL expiry. Ticket/redeem are the real API bindings.
const resolveStashThumbnail = createThumbnailResolver({
    createTicket: createStashDownloadTicket,
    redeemTicket: redeemStashDownloadTicket,
});

function sortStashItems(items, sort) {
    const list = Array.isArray(items) ? [...items] : [];
    if (sort === 'name') {
        list.sort((a, b) => String(a.title || '').localeCompare(String(b.title || '')));
    } else if (sort === 'size') {
        list.sort((a, b) => Number(b.metadata?.size || 0) - Number(a.metadata?.size || 0));
    } else {
        list.sort((a, b) => Number(b.updated_at || b.created_at || 0) - Number(a.updated_at || a.created_at || 0));
    }
    return list;
}

function updateStashSelectionUi() {
    const root = document.querySelector('.plexistash-filemanager');
    if (!root) return;
    const bar = root.querySelector('[data-stash-selection-bar]');
    const text = root.querySelector('[data-stash-selection-text]');
    const count = state.stashSelection.size;
    if (bar) bar.hidden = count === 0;
    if (text) text.textContent = `${count} selected`;
    root.querySelectorAll('[data-stash-select]').forEach((checkbox) => {
        checkbox.checked = state.stashSelection.has(String(checkbox.dataset.itemId || ''));
        checkbox.closest('.plexistash-file-card')?.classList.toggle('is-selected', checkbox.checked);
    });
}

function clearStashSelection() {
    state.stashSelection.clear();
    updateStashSelectionUi();
}

async function runStashBulkAction(action) {
    const selected = state.stash.items.filter((item) => state.stashSelection.has(String(item.id)));
    if (!selected.length) return;
    if (action === 'download') {
        for (const item of selected) await downloadStashItem(item);
        window.showToast?.(`${selected.length} download${selected.length === 1 ? '' : 's'} started`, 'success');
        return;
    }
    if (action === 'pin') {
        const results = await Promise.all(
            selected.filter((item) => !item.pinned).map((item) => pinStashItem(item.id, true)),
        );
        if (results.some((result) => result?.error)) {
            window.showToast?.('Some items could not be pinned', 'error');
        } else {
            window.showToast?.(`${selected.length} item${selected.length === 1 ? '' : 's'} pinned`, 'success');
        }
        clearStashSelection();
        await loadDomainHome('plexistash');
        return;
    }
    if (action === 'delete') {
        if (!window.confirm(`Delete ${selected.length} selected item${selected.length === 1 ? '' : 's'}?`)) return;
        const results = await Promise.all(selected.map((item) => deleteStashItem(item.id)));
        if (results.some((result) => result?.error)) {
            window.showToast?.('Some items could not be deleted', 'error');
        } else {
            window.showToast?.(`${selected.length} item${selected.length === 1 ? '' : 's'} deleted`, 'success');
        }
        state.stashSelection.clear();
        await loadDomainHome('plexistash');
    }
}

function createStashCardMenu(item, appId) {
    const wrap = document.createElement('div');
    wrap.className = 'plexistash-card-menu-wrap';
    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'icon-btn plexistash-card-more';
    trigger.setAttribute('aria-label', 'More actions');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.appendChild(createIcon('dots-three'));

    const menu = document.createElement('div');
    menu.className = 'plexistash-card-menu';
    menu.setAttribute('role', 'menu');
    menu.hidden = true;

    const add = (label, iconName, handler, danger = false) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `plexistash-card-menu-item${danger ? ' plexistash-danger' : ''}`;
        button.setAttribute('role', 'menuitem');
        button.append(createIcon(iconName), document.createTextNode(label));
        button.addEventListener('click', async (event) => {
            event.stopPropagation();
            menu.hidden = true;
            trigger.setAttribute('aria-expanded', 'false');
            await handler();
        });
        menu.appendChild(button);
    };

    add('Preview', 'eye', () => {
        openStashViewer(item, { onDetails: () => void openSuiteHome(appId, item) });
    });
    add('Details', 'info', () => void openSuiteHome(appId, item));
    add('Download', 'download-simple', async () => {
        if (!(await downloadStashItem(item))) return;
        window.showToast?.('Download started', 'success');
    });
    add(item.pinned ? 'Unpin' : 'Pin', 'push-pin', async () => {
        const result = await pinStashItem(item.id, !item.pinned);
        if (result?.error) {
            window.showToast?.(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        await loadDomainHome(appId);
    });
    add('Delete', 'trash', async () => {
        if (!window.confirm(`Delete "${item.title || 'this item'}"?`)) return;
        const result = await deleteStashItem(item.id);
        if (result?.error) {
            window.showToast?.(`Could not delete item: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        state.stashSelection.delete(String(item.id));
        window.showToast?.('Item deleted', 'success');
        await loadDomainHome(appId);
    }, true);

    trigger.addEventListener('click', (event) => {
        event.stopPropagation();
        const willOpen = menu.hidden;
        document.querySelectorAll('.plexistash-card-menu').forEach((other) => { other.hidden = true; });
        menu.hidden = !willOpen;
        trigger.setAttribute('aria-expanded', String(willOpen));
    });
    wrap.addEventListener('click', (event) => event.stopPropagation());
    wrap.append(trigger, menu);
    return wrap;
}

function renderDomainItems(appId, items, hasMore = false) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    recentGrid.classList.remove('plexisuite-workspace-grid', 'plexisuite-domain-grid', 'plexisuite-stash-home');
    recentGrid.innerHTML = '';
    let host = recentGrid;
    if (appId === 'plexistash') {
        recentGrid.classList.add('plexisuite-stash-home');
        recentGrid.classList.toggle('is-list', state.stashViewMode === 'list');
        const shell = renderStashDashboard({
            scopes: STASH_HOME_SCOPES,
            activeScope: state.stashFilter.scope === 'pinned' ? 'pinned' : state.stashFilter.scope,
            collections: state.stashCollections || [],
            activeCollectionId: state.stashFilter.collectionId,
            onSelectScope: (scope) => {
                state.stashFilter = { scope, pinned: false, collectionId: null, serverId: '' };
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onSelectCollection: (collectionId) => {
                state.stashFilter = { scope: '', pinned: false, collectionId, serverId: '' };
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            onCreateCollection: () => void createStashCollectionFlow(),
            onUpload: () => openFilePickerUpload(),
            onNewLink: () => void openStashCreator({ initialType: 'link' }),
            onNewNote: () => void openStashCreator({ initialType: 'note' }),
            onNewFolder: () => void createStashCollectionFlow(),
            onRefresh: () => void loadDomainHome('plexistash', null, state.routeGeneration, null),
            viewMode: state.stashViewMode,
            onViewModeChange: (mode) => {
                state.stashViewMode = mode;
                setStashViewMode(mode);
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            sort: state.stashSort,
            onSortChange: (sort) => {
                state.stashSort = sort;
                void loadDomainHome('plexistash', null, state.routeGeneration, null);
            },
            selectedCount: state.stashSelection.size,
            onBulkAction: (action) => void runStashBulkAction(action),
            onClearSelection: clearStashSelection,
        });
        shell.classList.toggle('is-list', state.stashViewMode === 'list');
        recentGrid.appendChild(shell);
        host = shell.querySelector('[data-stash-items]') || shell;
        void hydrateStashStorage(shell);
    }
    if (!items.length) {
        const empty = document.createElement('div');
        empty.className = 'plexistash-empty plexisuite-empty-state';
        empty.appendChild(createIcon(appId === 'plexistash' ? 'vault' : 'table'));
        const heading = document.createElement('strong');
        heading.textContent = appId === 'plexistash' ? 'No matching Stash items' : 'No matching workbooks';
        const detail = document.createElement('span');
        detail.textContent = appId === 'plexisum'
            ? 'Sum turns Plexichat conversations into collaborative spreadsheets. Create your first workbook to get started.'
            : 'Try a different search or create something new.';
        empty.append(heading, detail);
        if (appId === 'plexistash') {
            const upload = document.createElement('button');
            upload.type = 'button';
            upload.className = 'btn btn-primary';
            upload.append(createIcon('upload-simple'));
            upload.appendChild(document.createTextNode(' Upload files'));
            upload.addEventListener('click', () => openFilePickerUpload());
            empty.appendChild(upload);
        }
        if (appId === 'plexisum') {
            const actions = document.createElement('div');
            actions.className = 'plexisuite-empty-actions';
            const create = document.createElement('button');
            create.type = 'button';
            create.className = 'btn btn-primary';
            create.append(createIcon('plus'));
            create.appendChild(document.createTextNode(' Create workbook'));
            create.addEventListener('click', () => void createDomainItem('plexisum'));
            actions.appendChild(create);
            const openFile = document.createElement('button');
            openFile.type = 'button';
            openFile.className = 'btn btn-secondary';
            openFile.append(createIcon('folder-open'));
            openFile.appendChild(document.createTextNode(' Open .plexisum file'));
            openFile.addEventListener('click', () => void openLocalPlexisumFile());
            actions.appendChild(openFile);
            empty.appendChild(actions);
        }
        host.appendChild(empty);
        if (appId === 'plexisum') void renderLocalDrafts(recentGrid);
        updateStashSelectionUi();
        return;
    }
    const sorted = appId === 'plexistash' ? sortStashItems(items, state.stashSort) : items;
    for (const item of sorted) host.appendChild(renderDomainCard(item, appId));
    if (appId === 'plexisum') {
        const importRow = document.createElement('button');
        importRow.type = 'button';
        importRow.className = 'plexisuite-import-action';
        importRow.append(createIcon('folder-open'));
        importRow.appendChild(document.createTextNode(' Open a .plexisum file from this device'));
        importRow.addEventListener('click', () => void openLocalPlexisumFile());
        recentGrid.appendChild(importRow);
        void renderLocalDrafts(recentGrid);
    }
    if (hasMore) {
        const loadMore = document.createElement('button');
        loadMore.type = 'button';
        loadMore.className = 'btn btn-secondary plexisuite-load-more';
        loadMore.append(createIcon('arrow-down'));
        loadMore.appendChild(document.createTextNode(' Load more'));
        loadMore.addEventListener('click', () => {
            const q = elements().search?.value.trim().toLowerCase() || null;
            void loadDomainHome(appId, null, state.routeGeneration, q, true);
        });
        host.appendChild(loadMore);
    }
    updateStashSelectionUi();
}

function renderDomainCard(item, appId) {
    const card = document.createElement('article');
    card.className = appId === 'plexistash'
        ? 'plexistash-file-card plexisuite-domain-card'
        : 'plexisuite-recent-card plexisuite-domain-card';
    card.dataset.itemId = item.id || '';

    if (appId === 'plexistash') {
        const itemId = String(item.id);
        const checkbox = document.createElement('input');
        checkbox.type = 'checkbox';
        checkbox.className = 'plexistash-select';
        checkbox.dataset.stashSelect = '';
        checkbox.dataset.itemId = itemId;
        checkbox.checked = state.stashSelection.has(itemId);
        checkbox.setAttribute('aria-label', `Select ${item.title || 'item'}`);
        checkbox.addEventListener('click', (event) => event.stopPropagation());
        checkbox.addEventListener('change', () => {
            if (checkbox.checked) state.stashSelection.add(itemId);
            else state.stashSelection.delete(itemId);
            card.classList.toggle('is-selected', checkbox.checked);
            updateStashSelectionUi();
        });
        card.appendChild(checkbox);

        const primary = document.createElement('button');
        primary.type = 'button';
        primary.className = 'plexistash-file-main';
        primary.setAttribute('aria-label', `Preview ${item.title || 'untitled item'}`);
        const thumb = createStashCardPreview(item, resolveStashThumbnail)
            || createStashFileTypePreview(item);
        if (thumb) {
            primary.appendChild(thumb);
        } else {
            const icon = document.createElement('span');
            icon.className = 'plexistash-file-icon';
            icon.appendChild(createIcon(item.item_type === 'note'
                ? 'note'
                : item.item_type === 'link'
                    ? 'link'
                    : 'file'));
            primary.appendChild(icon);
        }
        const copy = document.createElement('span');
        copy.className = 'plexistash-file-copy';
        const title = document.createElement('strong');
        title.textContent = item.title || 'Untitled';
        const detail = document.createElement('span');
        detail.textContent = stashItemMetaLine(item) || (item.scope === 'server' ? 'Shared' : 'Personal');
        copy.append(title, detail);
        primary.appendChild(copy);
        if (item.pinned) {
            const pinMark = document.createElement('span');
            pinMark.className = 'plexistash-file-pinned';
            pinMark.append(createIcon('push-pin'), document.createTextNode('Pinned'));
            primary.appendChild(pinMark);
        }
        primary.addEventListener('click', () => {
            openStashViewer(item, { onDetails: () => void openSuiteHome(appId, item) });
        });
        card.append(primary, createStashCardMenu(item, appId));
        return card;
    }

    const open = () => {
        void openSuiteHome(appId, item);
    };
    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'plexisuite-card-main';
    primary.setAttribute('aria-label', `Open ${item.title || 'untitled item'}`);

    const icon = document.createElement('span');
    icon.className = 'plexisuite-recent-icon';
    icon.appendChild(createIcon('table'));
    primary.appendChild(icon);

    const copy = document.createElement('span');
    copy.className = 'plexisuite-recent-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled';
    const detail = document.createElement('span');
    detail.textContent = `Revision ${item.current_revision || 0}${item.scope === 'server' ? ' · shared' : ' · personal'}`;
    copy.append(title, detail);
    primary.appendChild(copy);
    primary.addEventListener('click', open);

    card.appendChild(primary);

    if (appId === 'plexisum') {
        // Pin/unpin floats the workbook to the top of the Sum home.
        const pin = document.createElement('button');
        pin.type = 'button';
        pin.className = 'icon-btn plexisuite-card-action';
        pin.title = item.pinned ? 'Unpin workbook' : 'Pin workbook';
        pin.setAttribute('aria-label', pin.title);
        pin.appendChild(createIcon(item.pinned ? 'push-pin' : 'push-pin-simple'));
        pin.addEventListener('click', async () => {
            const result = await pinSumWorkbook(item.id, !item.pinned);
            if (result?.error) {
                window.showToast(`Could not update pin: ${result.error.message || 'request failed'}`, 'error');
                return;
            }
            await loadDomainHome(appId);
            window.showToast(item.pinned ? 'Workbook unpinned' : 'Workbook pinned', 'success');
        });
        card.appendChild(pin);
        // Large-workbook / indexing status chips (server-reported).
        const statuses = [];
        if (item.index_state && item.index_state !== 'none') {
            statuses.push({ key: item.index_state, label: item.index_state === 'indexed' ? 'Indexed' : 'Indexing' });
        }
        if (item.calculation_state && item.calculation_state !== 'none') {
            statuses.push({ key: item.calculation_state, label: item.calculation_state === 'calculated' ? 'Formulas' : 'Calculating' });
        }
        if (statuses.length) {
            const meta = document.createElement('div');
            meta.className = 'plexisuite-sum-meta';
            for (const status of statuses) {
                const chip = document.createElement('span');
                chip.className = `plexisuite-status-badge is-${status.key}`;
                chip.textContent = status.label;
                meta.appendChild(chip);
            }
            card.appendChild(meta);
        }
    }
    return card;
}

function renderArtifactTemplates(appId, container) {
    const templates = ARTIFACT_TEMPLATES[appId];
    if (!templates?.length) return;
    const section = document.createElement('section');
    section.className = 'plexisuite-templates';
    section.setAttribute('aria-label', `${appLabelFor(appId)} templates`);

    const heading = document.createElement('div');
    heading.className = 'plexisuite-section-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'plexisuite-kicker';
    kicker.textContent = 'Templates';
    const title = document.createElement('h3');
    title.textContent = 'Start from a template';
    copy.append(kicker, title);
    heading.appendChild(copy);
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'plexisuite-template-grid';
    for (const template of templates) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-template-card';
        card.setAttribute('aria-label', `Create a ${template.title}`);
        card.append(createIcon(template.icon));
        const copyBlock = document.createElement('span');
        copyBlock.className = 'plexisuite-template-copy';
        const name = document.createElement('strong');
        name.textContent = template.title;
        const summary = document.createElement('span');
        summary.textContent = template.summary;
        copyBlock.append(name, summary);
        card.appendChild(copyBlock);
        card.addEventListener('click', () => void createFromTemplate(appId, template));
        grid.appendChild(card);
    }
    section.appendChild(grid);
    container.appendChild(section);
}

/**
 * Render the PlexiSum template row on the Sum home: server-flagged template
 * workbooks the user can instantiate copies from. Templates are fetched
 * through the same workbooks endpoint with ``template=true``.
 */
async function renderSumTemplates(container) {
    if (!container) return;
    container.querySelectorAll('.plexisuite-sum-templates').forEach((el) => el.remove());
    const result = await getSumWorkbooks({ limit: 12, template: true });
    const templates = result?.error ? [] : (Array.isArray(result.items) ? result.items : []);
    if (!templates.length) return;
    const section = document.createElement('section');
    section.className = 'plexisuite-templates plexisuite-sum-templates';
    section.setAttribute('aria-label', 'Workbook templates');

    const heading = document.createElement('div');
    heading.className = 'plexisuite-section-heading';
    const copy = document.createElement('div');
    const kicker = document.createElement('p');
    kicker.className = 'plexisuite-kicker';
    kicker.textContent = 'Templates';
    const title = document.createElement('h3');
    title.textContent = 'Start from a template';
    copy.append(kicker, title);
    heading.appendChild(copy);
    section.appendChild(heading);

    const grid = document.createElement('div');
    grid.className = 'plexisuite-template-grid';
    for (const template of templates) {
        const card = document.createElement('button');
        card.type = 'button';
        card.className = 'plexisuite-template-card';
        card.setAttribute('aria-label', `Create a workbook from ${template.title}`);
        card.append(createIcon('table'));
        const copyBlock = document.createElement('span');
        copyBlock.className = 'plexisuite-template-copy';
        const name = document.createElement('strong');
        name.textContent = template.title;
        const summary = document.createElement('span');
        summary.textContent = `Revision ${template.current_revision || 0} · instantiate your own copy`;
        copyBlock.append(name, summary);
        card.appendChild(copyBlock);
        card.addEventListener('click', () => void createSumFromTemplate(template));
        grid.appendChild(card);
    }
    section.appendChild(grid);
    container.appendChild(section);
}

async function createSumFromTemplate(template) {
    const proposed = template.title ? `${template.title} copy` : 'Untitled workbook';
    const title = window.prompt('Name your new workbook:', proposed);
    if (!title || !title.trim()) return;
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, 'Creating workbook from template...');
    try {
        const result = await createSumWorkbookFromTemplate(template.id, { title: title.trim() });
        if (result?.error) {
            window.showToast(`Could not create workbook: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Workbook created from template', 'success');
        updateHash('plexisum', result.id || null);
        await openSuiteHome('plexisum', result, false);
    } finally {
        setContainerLoading(recentGrid, false);
    }
}

function renderArtifactDomainCard(item, appId) {
    const card = document.createElement('article');
    card.className = 'plexisuite-recent-card plexisuite-domain-card plexisuite-artifact-card';
    card.dataset.itemId = item.id || '';

    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'plexisuite-card-main';
    primary.setAttribute('aria-label', `Open ${item.title || 'untitled document'}`);
    primary.addEventListener('click', () => openAppHome(appId, item));

    const icon = document.createElement('span');
    icon.className = 'plexisuite-recent-icon';
    icon.appendChild(createIcon(artifactIconForApp(appId)));
    primary.appendChild(icon);

    const copy = document.createElement('span');
    copy.className = 'plexisuite-recent-copy';
    const title = document.createElement('strong');
    title.textContent = item.title || 'Untitled document';
    const summary = document.createElement('span');
    summary.textContent = item.summary || `${appLabelFor(appId)} · ${artifactScopeLabel(item)}`;
    copy.append(title, summary);
    primary.appendChild(copy);
    card.appendChild(primary);

    const meta = document.createElement('div');
    meta.className = 'plexisuite-artifact-meta';
    const status = document.createElement('span');
    status.className = `plexisuite-status-badge is-${statusTone(item.status)}`;
    status.textContent = item.status || 'draft';
    meta.appendChild(status);
    const updated = document.createElement('time');
    const updatedValue = Number(item.updatedAt || item.createdAt);
    if (Number.isFinite(updatedValue) && updatedValue > 0) {
        updated.dateTime = new Date(updatedValue).toISOString();
        updated.textContent = new Date(updatedValue).toLocaleDateString();
    }
    meta.appendChild(updated);
    card.appendChild(meta);
    return card;
}

// Render a real onboarding empty-state for an artifact-domain app: the app's
// tagline, feature list, and onboarding steps, plus a create CTA. When the
// user is searching, this degrades to a "no matches" notice instead.
function buildArtifactOnboarding(appId, query) {
    const manifest = artifactAppManifest(appId);
    const empty = document.createElement('div');
    empty.className = 'plexisuite-empty-state plexisuite-onboarding';
    empty.appendChild(createIcon(manifest ? manifest.icon : artifactIconForApp(appId)));
    const heading = document.createElement('strong');
    heading.textContent = query
        ? 'No matching documents'
        : (manifest ? manifest.label : appLabelFor(appId)) + ' — welcome';
    empty.appendChild(heading);
    const detail = document.createElement('span');
    detail.textContent = query
        ? 'Try a different search or clear the search box.'
        : (manifest ? manifest.tagline : 'Create a new document or start from a template above.');
    empty.appendChild(detail);
    if (!query && manifest && manifest.features && manifest.features.length) {
        const features = document.createElement('ul');
        features.className = 'plexisuite-onboarding-features';
        manifest.features.forEach(function (feature) {
            const li = document.createElement('li');
            li.textContent = feature;
            features.appendChild(li);
        });
        empty.appendChild(features);
    }
    if (!query && manifest && manifest.onboardingSteps && manifest.onboardingSteps.length) {
        const steps = document.createElement('ol');
        steps.className = 'plexisuite-onboarding-steps';
        manifest.onboardingSteps.forEach(function (step) {
            const li = document.createElement('li');
            li.textContent = step;
            steps.appendChild(li);
        });
        empty.appendChild(steps);
    }
    if (!query) {
        const cta = document.createElement('button');
        cta.type = 'button';
        cta.className = 'btn btn-primary';
        cta.textContent = manifest ? manifest.createLabel : 'Create';
        cta.addEventListener('click', function () {
            const app = getSuiteAppManifest(appId);
            const createAction = app?.createAction;
            const editorCreators = {
                'create-plexiscribe': window.createPlexiscribe,
                'create-plexiscript': window.createPlexiscript,
                'create-plexiboard': window.createWhiteboard,
            };
            const creator = createAction && editorCreators[createAction];
            if (typeof creator === 'function') {
                creator();
            } else {
                window.showToast(`${manifest ? manifest.label : appId} editor is still loading. Please try again.`, 'warning');
            }
        });
        empty.appendChild(cta);
    }
    return empty;
}

function renderArtifactDomainView(appId, items, query, hasMore = false, onLoadMore = null) {
    const { recentGrid } = elements();
    if (!recentGrid) return;
    recentGrid.classList.remove('plexisuite-workspace-grid');
    recentGrid.classList.add('plexisuite-domain-grid');
    recentGrid.innerHTML = '';
    if (!query) renderArtifactTemplates(appId, recentGrid);

    const list = document.createElement('div');
    list.className = 'plexisuite-artifact-list';
    list.setAttribute('aria-label', RECENT_TITLES[appId] || `${appLabelFor(appId)} documents`);

    if (!items.length) {
        const empty = buildArtifactOnboarding(appId, query);
        list.appendChild(empty);
    } else {
        for (const item of items) list.appendChild(renderArtifactDomainCard(item, appId));
    }
    recentGrid.appendChild(list);

    if (hasMore && !query) {
        const loadMore = document.createElement('button');
        loadMore.type = 'button';
        loadMore.className = 'btn btn-secondary plexisuite-load-more';
        loadMore.append(createIcon('arrow-down'));
        loadMore.appendChild(document.createTextNode(' Load more'));
        loadMore.addEventListener('click', () => {
            if (typeof onLoadMore === 'function') onLoadMore();
        });
        recentGrid.appendChild(loadMore);
    }
}

async function loadDomainHome(appId, selectedId = null, routeGeneration = state.routeGeneration, query = null, append = false) {
    const { recentGrid, recentStatus } = elements();
    const loadSeq = ++state.domainLoadSeq;
    const bucket = appId === 'plexistash' ? 'stash' : 'sum';
    const isCurrentRoute = () => (
        loadSeq === state.domainLoadSeq
        && routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    // ``append`` continues an already-rendered list; a fresh load starts from
    // the top. Both Stash and Sum paginate server-side via offset/limit so
    // large vaults/workspaces are not silently capped at the first page.
    const offset = append ? (Array.isArray(state[bucket].items) ? state[bucket].items.length : 0) : 0;
    const serverQuery = query || undefined;
    setContainerLoading(recentGrid, true, `Loading ${appId === 'plexistash' ? 'Stash' : 'Sum'}...`);
    try {
        if (appId === 'plexistash') {
            try {
                const collectionsResult = await getStashCollections();
                if (!collectionsResult?.error && Array.isArray(collectionsResult?.collections)) {
                    state.stashCollections = collectionsResult.collections;
                }
            } catch {
                state.stashCollections = [];
            }
        }
        const result = appId === 'plexistash'
            ? await getStashItems({
                  limit: 50,
                  offset,
                  search: serverQuery,
                  scope: state.stashFilter.scope,
                  pinned: state.stashFilter.scope === 'pinned' ? true : undefined,
                  collectionId: state.stashFilter.collectionId || '',
              })
            : await getSumWorkbooks({ limit: 50, offset, search: serverQuery });
        if (!isCurrentRoute()) return;
        if (result?.error) {
            renderError(recentGrid, result.error.message || `Could not load ${appId}`, () => {
                void loadDomainHome(appId, selectedId, state.routeGeneration, query);
            });
            setStatus(recentStatus, 'Unavailable', 'alert');
            return;
        }
        const fetched = Array.isArray(result?.items) ? result.items : [];
        const items = append && Array.isArray(state[bucket].items)
            ? state[bucket].items.concat(fetched)
            : fetched;
        const total = Number(result?.total ?? items.length);
        state[bucket] = { items, total, hasMore: offset + fetched.length < total };
        // A non-null ``query`` means the server already filtered by title;
        // otherwise fall back to the search box (which may hold a stale query
        // on retry/refresh). Either way the in-memory filter stays a cheap
        // no-op on the server-filtered result set.
        const activeQuery = query !== null
            ? String(query || '').trim().toLowerCase()
            : (elements().search?.value.trim().toLowerCase() || '');
        renderDomainItems(appId, filterDomainItems(appId, items, activeQuery), state[bucket].hasMore);
        // Workbook templates ride along with the Sum home (the README home
        // contract lists them); they are server-flagged workbooks the user can
        // instantiate copies from.
        if (appId === 'plexisum' && !activeQuery) {
            void renderSumTemplates(recentGrid);
        }
        const label = appId === 'plexistash' ? 'item' : 'workbook';
        setStatus(recentStatus, `${items.length} of ${total} ${label}${total === 1 ? '' : 's'}`);
        if (selectedId) {
            recentGrid.querySelector(`[data-item-id="${CSS.escape(String(selectedId))}"]`)?.scrollIntoView({ block: 'nearest' });
            await loadDomainWorkspace(appId, selectedId, routeGeneration);
        }
    } catch (error) {
        if (!isCurrentRoute()) return;
        renderError(recentGrid, `Could not load ${appId}: ${error.message || 'request failed'}`, () => {
            void loadDomainHome(appId, selectedId, state.routeGeneration, query);
        });
        setStatus(recentStatus, 'Unavailable', 'alert');
    } finally {
        if (isCurrentRoute()) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

async function loadArtifactDomainHome(appId, selectedId = null, routeGeneration = state.routeGeneration, append = false) {
    const { recentGrid, recentStatus } = elements();
    const loadSeq = ++state.domainLoadSeq;
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    const type = artifactTypeForApp(appId);
    const pageState = state.artifactPages[appId]
        || (state.artifactPages[appId] = { offset: 0, total: 0, hasMore: false });
    const isCurrentRoute = () => (
        loadSeq === state.domainLoadSeq
        && routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    // ``append`` continues an already-rendered list; a fresh load starts from
    // the top. Artifact-domain apps paginate server-side via offset/limit so
    // large document/code/board libraries are not silently capped at one page.
    const offset = append ? pageState.offset : 0;
    setContainerLoading(recentGrid, true, `Loading ${app?.label || appId} documents...`);
    try {
        const result = await getArtifacts({
            artifact_type: type,
            limit: 100,
            offset,
            sort_by: 'updated_at',
            sort_order: 'desc',
            // The Scribe/Script/Board libraries only render metadata cards;
            // open via a full single-artifact GET. Skip the (up to 1 MB)
            // payload so listing hundreds of documents stays cheap.
            include_payload: false,
        });
        if (!isCurrentRoute()) return;
        if (result?.error) throw new Error(result.error.message || `Could not load ${app?.label || appId}`);
        const fetched = Array.isArray(result?.items) ? result.items : [];
        const items = append && Array.isArray(state.artifactItems[appId])
            ? state.artifactItems[appId].concat(fetched)
            : fetched;
        const total = Number(result?.total ?? items.length);
        state.artifactItems[appId] = items;
        state.artifactPages[appId] = {
            offset: offset + fetched.length,
            total,
            hasMore: offset + fetched.length < total,
        };
        const query = elements().search?.value.trim().toLowerCase() || '';
        renderArtifactDomainView(
            appId,
            filterArtifactDomainItems(appId, items, query),
            query,
            state.artifactPages[appId].hasMore,
            () => void loadArtifactDomainHome(appId, null, state.routeGeneration, true),
        );
        setStatus(recentStatus, `${items.length} of ${total} document${total === 1 ? '' : 's'}`);
        if (selectedId) {
            recentGrid.querySelector(`[data-item-id="${CSS.escape(String(selectedId))}"]`)?.scrollIntoView({ block: 'nearest' });
        }
    } catch {
        if (!isCurrentRoute()) return;
        // Graceful degradation: fall back to the universal recent projections
        // for this app when the listing endpoint is unreachable, and surface a
        // retryable notice instead of a hard failure.
        const fallback = state.recent.filter(
            (item) => item.appId === appId || item.artifactType === type,
        );
        renderArtifactDomainView(appId, fallback, '');
        const notice = document.createElement('div');
        notice.className = 'plexisuite-inline-notice';
        notice.setAttribute('role', 'status');
        notice.append(createIcon('warning-circle'));
        const message = document.createElement('span');
        message.textContent = `Could not load ${app?.label || appId} documents. Showing recent items only.`;
        notice.appendChild(message);
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'btn btn-secondary btn-sm';
        retry.textContent = 'Retry';
        retry.addEventListener('click', () => {
            void loadArtifactDomainHome(appId, selectedId, state.routeGeneration);
        });
        notice.appendChild(retry);
        recentGrid.appendChild(notice);
        setStatus(recentStatus, 'Limited view', 'alert');
    } finally {
        if (isCurrentRoute()) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

async function createFromTemplate(appId, template) {
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;
    const body = {
        artifact_type: template.artifactType,
        title: template.title,
        summary: template.summary,
        status: app.id === 'plexiboard' ? 'live' : 'completed',
        payload: template.buildPayload(),
    };
    try {
        const result = await createArtifact(body);
        if (result?.error) {
            window.showToast(`Could not create from template: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const created = result?.artifact || result?.data || result;
        const itemId = created?.id;
        window.showToast(`${template.title} created`, 'success');
        updateHash(appId, itemId || null);
        await openSuiteHome(appId, created || { id: itemId }, false);
    } catch (error) {
        window.showToast(`Could not create from template: ${error.message || 'request failed'}`, 'error');
    }
}

function renderAppHome(appId, selectedItem = null, routeGeneration = state.routeGeneration) {
    const { hero, title, subtitle, recentTitle, recentStatus, createButton } = elements();
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;

    setWorkspaceMode(false);
    state.activeAppId = appId;
    updateBreadcrumb([{ label: app.label }]);
    setUniversalHomeVisible(false);
    title.textContent = app.label;
    subtitle.textContent = app.id === 'plexichat'
        ? 'The communication core for every PlexiSuite workspace.'
        : `${app.label} uses Plexichat identity, permissions, storage, and collaboration.`;
    recentTitle.textContent = selectedItem
        ? 'Selected work'
        : (RECENT_TITLES[appId] || `Recent ${app.label} work`);
    setStatus(recentStatus, appAvailabilityLabel(app));
    createButton?.querySelector('span')?.replaceChildren(document.createTextNode(app.id === 'plexichat' ? 'Open chat' : 'New'));

    if (hero) {
        hero.innerHTML = '';
        hero.appendChild(createIcon(app.icon, 'plexisuite-hero-icon'));
        const copy = document.createElement('div');
        const heroCopy = APP_HERO_COPY[appId];
        const eyebrow = document.createElement('p');
        eyebrow.className = 'plexisuite-kicker';
        eyebrow.textContent = heroCopy?.kicker || 'App home';
        const heading = document.createElement('h2');
        heading.textContent = app.label;
        const detail = document.createElement('p');
        detail.textContent = selectedItem
            ? `You selected ${selectedItem.title || 'an item'}. Open it to edit, export, rename, or share.`
            : (heroCopy?.detail || 'A focused home for recent, pinned, shared, and newly created work.');
        copy.append(eyebrow, heading, detail);
        hero.appendChild(copy);
    }

    if (appId === 'plexistash' || appId === 'plexisum') {
        // A deep link into a plexisum workbook (or a direct open from a
        // recent/shared card) heads straight to the workspace. Warm the lazy
        // Univer chunk immediately — not idle-deferred — so the engine boot
        // overlaps the domain-home fetch that follows.
        if (appId === 'plexisum') warmSumUniverChunk({ immediate: true });
        void loadDomainHome(appId, selectedItem?.id || null, routeGeneration);
        return;
    }

    if (ARTIFACT_DOMAIN_APPS.includes(appId)) {
        if (selectedItem?.id) {
            // A deep link / direct open heads straight to the full-page
            // workspace (metadata, export, rename, delete) rather than the
            // chat-modal editor.
            void openArtifactWorkspace(app, selectedItem, routeGeneration);
            return;
        }
        void loadArtifactDomainHome(appId, null, routeGeneration);
        return;
    }

    const recent = state.recent.filter((item) => item.appId === appId || app.artifactTypes?.includes(item.artifactType));
    renderRecent(selectedItem ? [selectedItem, ...recent.filter((item) => item.id !== selectedItem.id)] : recent);
}

function renderUniversalHome() {
    const { hero, title, subtitle, recentTitle, recentStatus, createButton } = elements();
    setWorkspaceMode(false);
    state.activeAppId = null;
    updateBreadcrumb([]);
    setUniversalHomeVisible(true);
    renderJumpBackIn();
    title.textContent = 'PlexiSuite';
    subtitle.textContent = 'Your apps, artifacts, and shared work in one place.';
    recentTitle.textContent = 'Recent work';
    setStatus(recentStatus, state.recent.length ? `${state.recent.length} recent item${state.recent.length === 1 ? '' : 's'}` : 'Ready to explore');
    createButton?.querySelector('span')?.replaceChildren(document.createTextNode('New'));
    renderUniversalFeeds();
    if (hero) {
        hero.innerHTML = '';
        hero.appendChild(createIcon('sparkle', 'plexisuite-hero-icon'));
        const copy = document.createElement('div');
        const eyebrow = document.createElement('p');
        eyebrow.className = 'plexisuite-kicker';
        eyebrow.textContent = 'One core, many focused apps';
        const heading = document.createElement('h2');
        heading.textContent = 'Move from conversation to creation.';
        const detail = document.createElement('p');
        detail.textContent = 'Plexichat stays at the centre while every PlexiSuite app gets its own home and workflow.';
        copy.append(eyebrow, heading, detail);
        hero.appendChild(copy);
    }
    renderRecent();
}

function renderError(container, message, retry) {
    if (!container) return;
    container.innerHTML = '';
    const error = document.createElement('div');
    error.className = 'plexisuite-inline-error';
    error.setAttribute('role', 'alert');
    error.appendChild(createIcon('warning-circle'));
    const copy = document.createElement('span');
    copy.textContent = message;
    error.appendChild(copy);
    if (typeof retry === 'function') {
        const retryButton = document.createElement('button');
        retryButton.type = 'button';
        retryButton.className = 'btn btn-secondary btn-sm';
        retryButton.textContent = 'Retry';
        retryButton.addEventListener('click', retry);
        error.appendChild(retryButton);
    }
    container.appendChild(error);
}

function renderWorkspaceLoading(message) {
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, message);
}

function renderDomainWorkspace(appId, item) {
    const { recentGrid, recentTitle, recentStatus } = elements();
    if (!recentGrid || !item) return;
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    // Workspace mode: the shell stops being a scrollable page and becomes a
    // fixed viewport-height column (the workspace fills the remaining space).
    // Scoped to PlexiSum — the spreadsheet canvas needs a real definite
    // container. PlexiStash and the generic fallback workspace are content
    // panels that must keep the page's scroll behavior (a fixed-height
    // shell with overflow:hidden would clip their longer content).
    setWorkspaceMode(appId === 'plexisum');

    if (appId === 'plexisum') {
        // Real bounded-viewport grid workspace: the renderer adapter mounts
        // here with operation capture, revision tracking, CSV, sharing, and
        // range permissions — all backed by the Sum domain.
        if (!Array.isArray(item.sheets) || !item.sheets.length) {
            // A workbook must always carry at least one sheet. Surface an
            // explicit error instead of falling through to the generic
            // Stash-styled fallback surface (wrong labels + wrong affordances).
            renderError(recentGrid, 'This workbook has no sheets and could not be opened.', () => {
                void loadDomainWorkspace(appId, item.id, state.routeGeneration);
            });
            recentTitle.textContent = 'Workbook workspace';
            setStatus(recentStatus, 'Unavailable', 'alert');
            return;
        }
        recentTitle.textContent = 'Workbook workspace';
        setStatus(recentStatus, 'Loaded');
        mountSumWorkspace(recentGrid, item, {
            onBack: () => void openSuiteHome('plexisum'),
        });
        return;
    }

    if (appId === 'plexistash') {
        // Real Stash item workspace: metadata, tags, note editing, versions,
        // sharing, and permission-checked downloads — all backed by the Stash
        // domain. Binary previews/downloads stay ticket-gated.
        recentTitle.textContent = 'Item workspace';
        setStatus(recentStatus, 'Loaded');
        mountStashWorkspace(recentGrid, item, {
            onBack: () => void openSuiteHome('plexistash'),
        });
        return;
    }

    const workspace = document.createElement('section');
    workspace.className = 'plexisuite-domain-workspace';
    workspace.setAttribute('aria-label', 'PlexiStash workspace');

    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'btn btn-secondary';
    back.append(createIcon('arrow-left'));
    back.appendChild(document.createTextNode(' Back to app home'));
    back.addEventListener('click', () => {
        void openSuiteHome(appId);
    });
    workspace.appendChild(back);

    const heading = document.createElement('div');
    heading.className = 'plexisuite-workspace-heading';
    const icon = createIcon('vault', 'plexisuite-hero-icon');
    const copy = document.createElement('div');
    const title = document.createElement('h3');
    title.textContent = item.title || 'Untitled item';
    const detail = document.createElement('p');
    detail.textContent = `${item.item_type || 'item'} · ${item.scope || 'personal'}${item.pinned ? ' · pinned' : ''}`;
    copy.append(title, detail);
    heading.append(icon, copy);
    workspace.appendChild(heading);

    const info = document.createElement('div');
    info.className = 'plexisuite-workspace-info';
    const description = document.createElement('p');
    description.textContent = item.description || 'This item is ready for preview, sharing, and version-aware editing.';
    info.appendChild(description);
    if (Array.isArray(item.tags) && item.tags.length) {
        const tags = document.createElement('p');
        tags.textContent = `Tags: ${item.tags.join(', ')}`;
        info.appendChild(tags);
    }
    const notice = document.createElement('p');
    notice.className = 'plexisuite-workspace-notice';
    notice.textContent = 'Binary previews and downloads remain permission-checked by the Stash backend.';
    info.appendChild(notice);
    workspace.appendChild(info);
    recentGrid.appendChild(workspace);
    recentTitle.textContent = 'Item workspace';
    setStatus(recentStatus, 'Loaded');
}

function base64ToBytes(base64) {
    const binary = atob(String(base64 || ''));
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/**
 * Prompt to merge a pending linked draft when the workbook is opened live.
 *
 * After a reconnect, the live copy is already on screen; if the same workbook
 * still has an unsynced linked draft, surface a banner offering to merge the
 * offline edits (or review/discard them). Best-effort — a storage failure
 * must never break the live workspace.
 */
async function maybePromptForLinkedDraft(workbook) {
    try {
        const { recentGrid } = elements();
        if (!recentGrid) return;
        const { getDraft } = await import('./apps/plexisum/local-drafts.js');
        const { renderMergePrompt, shouldPromptForDraft } = await import('./apps/plexisum/merge-prompt.js');
        const draft = await getDraft(workbook.id);
        if (!shouldPromptForDraft(draft)) return;
        if (!recentGrid.isConnected || recentGrid.querySelector('.plexisuite-merge-prompt')) return;
        const prompt = renderMergePrompt({
            draft,
            onMerge: () => {
                prompt.remove();
                void openLocalDraft(workbook.id, { autoSync: true });
            },
            onReview: () => {
                prompt.remove();
                void openLocalDraft(workbook.id);
            },
            onDiscard: async () => {
                prompt.remove();
                const { removeDraft } = await import('./apps/plexisum/local-drafts.js');
                await removeDraft(workbook.id).catch(() => {});
                window.showToast('Pending local edits discarded', 'success');
            },
        });
        // Prepend, never append: in workspace mode #plexisuite-recent-grid is
        // a flex column whose workspace child (flex: 1 1 0) consumes all the
        // space, so an appended prompt is squeezed behind the sheet canvas and
        // its buttons become unclickable. Prepending keeps it above the
        // workspace, fully interactive.
        recentGrid.prepend(prompt);
    } catch {
        // The prompt is an enhancement; the live workspace already rendered.
    }
}

/** Best-effort: refresh the offline cache with the workbook's current file. */
async function cacheSumWorkbookFile(workbook) {
    try {
        const { getCachedWorkbook, putCachedWorkbook } = await import('./apps/plexisum/local-cache.js');
        const currentRevision = Number(workbook.current_revision) || 0;
        const cached = await getCachedWorkbook(workbook.id);
        // Skip the full-file download when the cached copy is already current,
        // so every live open does not re-download a large workbook over the
        // wire for a cache that already holds this exact revision.
        if (cached && Number(cached.revision) >= currentRevision) return;
        const file = await downloadSumWorkbookFile(workbook.id);
        if (file?.error || !file?.content) return;
        const bytes = base64ToBytes(file.content);
        await putCachedWorkbook(
            workbook.id,
            currentRevision,
            workbook.title || 'Untitled workbook',
            bytes,
        );
    } catch (error) {
        console.warn('[PlexiSum] offline cache refresh failed:', error);
    }
}

/** Cold-open a workbook from the offline cache when the server is unreachable. */
async function openCachedWorkbookOffline(objectId) {
    const { getCachedWorkbook } = await import('./apps/plexisum/local-cache.js');
    const cached = await getCachedWorkbook(objectId);
    if (!cached || !cached.bytes) return false;
    const { getDraft } = await import('./apps/plexisum/local-drafts.js');
    const draft = await getDraft(objectId);
    const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
    // A linked draft holds the user's un-synced edits plus the original
    // baseline; restore it so the edits survive the reload and stay mergeable.
    const handle = draft?.bytes
        ? await openLocalWorkbook(draft.bytes, {
            title: cached.title,
            baseline: draft.baseline ?? cached.bytes,
        })
        : await openLocalWorkbook(cached.bytes, { title: cached.title });
    const { recentGrid, recentTitle, recentStatus } = elements();
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    setWorkspaceMode(true);
    recentTitle.textContent = draft?.bytes ? 'Workbook (offline copy · unsynced edits)' : 'Workbook (offline copy)';
    setStatus(recentStatus, 'Opened from offline cache', 'alert');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename: `${cached.title || 'workbook'}.plexisum`,
        onUpload: null,
        onBack: () => void openSuiteHome('plexisum'),
        onResyncFromServer: () => resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
    });
    return true;
}

/** Reopen a recoverable local draft in the local viewer (no server). */
async function openLocalDraft(id, { autoSync = false } = {}) {
    const { getDraft } = await import('./apps/plexisum/local-drafts.js');
    const draft = await getDraft(id);
    if (!draft || !draft.bytes) return;
    const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
    const handle = await openLocalWorkbook(draft.bytes, {
        title: draft.title,
        baseline: draft.baseline ?? undefined,
    });
    const { recentGrid, recentTitle, recentStatus } = elements();
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    setWorkspaceMode(true);
    recentTitle.textContent = draft.linked ? 'Workbook (local draft)' : 'Local draft';
    setStatus(recentStatus, 'Local draft', 'alert');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename: `${draft.title || 'workbook'}.plexisum`,
        onUpload: null,
        onBack: () => void openSuiteHome('plexisum'),
        onResyncFromServer: () => resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
        autoSyncOnce: autoSync && draft.linked,
    });
}

/** Render the recoverable local drafts block on the PlexiSum home. */
async function renderLocalDrafts(grid) {
    let drafts;
    try {
        const { listDrafts } = await import('./apps/plexisum/local-drafts.js');
        drafts = await listDrafts();
    } catch {
        return;
    }
    if (!Array.isArray(drafts) || !drafts.length) return;
    if (!grid || !grid.isConnected) return;

    const section = document.createElement('section');
    section.className = 'plexisuite-local-drafts';
    const heading = document.createElement('h4');
    heading.textContent = 'Local drafts';
    section.appendChild(heading);

    const list = document.createElement('ul');
    for (const draft of drafts) {
        const row = document.createElement('li');
        const label = document.createElement('span');
        label.className = 'plexisuite-local-draft-label';
        label.textContent = `${draft.title || 'Untitled workbook'}${draft.linked ? ' · linked' : ' · local only'}`;
        const reopen = document.createElement('button');
        reopen.type = 'button';
        reopen.className = 'btn btn-secondary btn-sm';
        reopen.textContent = 'Reopen';
        reopen.addEventListener('click', () => void openLocalDraft(draft.id));
        const discard = document.createElement('button');
        discard.type = 'button';
        discard.className = 'btn btn-secondary btn-sm';
        discard.textContent = 'Discard';
        discard.addEventListener('click', async () => {
            const { removeDraft } = await import('./apps/plexisum/local-drafts.js');
            await removeDraft(draft.id).catch(() => {});
            row.remove();
            if (!list.children.length) section.remove();
        });
        row.append(label, reopen, discard);
        list.appendChild(row);
    }
    section.appendChild(list);
    grid.appendChild(section);
}

async function loadDomainWorkspace(appId, objectId, routeGeneration = state.routeGeneration) {
    const { recentGrid } = elements();
    const isCurrentRoute = () => (
        routeGeneration === state.routeGeneration
        && state.activeAppId === appId
    );
    if (!isCurrentRoute()) return;
    renderWorkspaceLoading(`Loading ${appId === 'plexistash' ? 'Stash item' : 'workbook'}...`);
    try {
        const result = appId === 'plexistash'
            ? await getStashItem(objectId)
            : await getSumWorkbook(objectId);
        if (!isCurrentRoute()) return;
        if (result?.error) {
            if (appId === 'plexisum' && isCurrentRoute()) {
                try {
                    if (await openCachedWorkbookOffline(objectId)) return;
                } catch {
                    // fall through to the inline error below
                }
            }
            renderError(recentGrid, result.error.message || 'Workspace unavailable', () => {
                void loadDomainWorkspace(appId, objectId, state.routeGeneration);
            });
            return;
        }
        const item = result?.item || result?.workbook || result;
        if (!item || typeof item !== 'object' || !item.id) {
            renderError(recentGrid, 'Workspace unavailable: the item was not found.', () => {
                void loadDomainWorkspace(appId, objectId, state.routeGeneration);
            });
            return;
        }
        if (isCurrentRoute()) renderDomainWorkspace(appId, item);
        // Warm the offline cache after a successful live load (non-blocking).
        if (appId === 'plexisum') {
            void cacheSumWorkbookFile(item);
            // A linked draft (edits made offline) that is still pending prompts
            // the user to merge it now that the server is reachable again.
            if (isCurrentRoute()) void maybePromptForLinkedDraft(item);
        }
    } catch (error) {
        if (!isCurrentRoute()) return;
        if (appId === 'plexisum') {
            try {
                if (await openCachedWorkbookOffline(objectId)) return;
            } catch {
                // fall through to the inline error below
            }
        }
        renderError(recentGrid, error.message || 'Workspace unavailable', () => {
            void loadDomainWorkspace(appId, objectId, state.routeGeneration);
        });
    } finally {
        if (isCurrentRoute()) recentGrid?.setAttribute('aria-busy', 'false');
    }
}

async function loadSuiteData() {
    if (window.PLEXICHAT_API_READY) await window.PLEXICHAT_API_READY;
    const { appGrid, recentGrid, appStatus, recentStatus } = elements();
    setContainerLoading(appGrid, true, 'Loading PlexiSuite apps...');
    setStatus(appStatus, 'Loading PlexiSuite apps...');
    setContainerLoading(recentGrid, true, 'Loading recent work...');
    setStatus(recentStatus, 'Loading recent work...');
    const feedUi = elements();
    const feedLoads = [
        [feedUi.pinnedGrid, feedUi.pinnedStatus, 'Loading pinned items...'],
        [feedUi.sharedGrid, feedUi.sharedStatus, 'Loading shared items...'],
        [feedUi.activityGrid, feedUi.activityStatus, 'Loading activity...'],
    ];
    feedLoads.forEach(([grid, status, message]) => {
        setContainerLoading(grid, true, message);
        setStatus(status, message);
    });

    const settledResults = await Promise.allSettled([
        getSuiteApps(),
        getSuiteRecentItems(),
        getSuitePinnedItems(),
        getSuiteSharedItems(),
        getSuiteActivity(),
    ]);
    const resultAt = (index, message) => settledResults[index].status === 'fulfilled'
        ? settledResults[index].value
        : { error: { message } };
    const appsResult = resultAt(0, 'App catalog request failed');
    const recentResult = resultAt(1, 'Recent work request failed');
    const pinnedResult = resultAt(2, 'Pinned items request failed');
    const sharedResult = resultAt(3, 'Shared items request failed');
    const activityResult = resultAt(4, 'Activity request failed');

    if (appsResult?.error) {
        state.apps = normalizeApps([], true);
        renderApps();
        window.showToast('Using the local PlexiSuite app catalog while the server is unavailable.', 'warning');
    } else {
        state.apps = normalizeApps(appsResult?.apps);
        renderApps();
    }
    // Prefetch the lazy Univer chunk during idle time (now that the app
    // catalog is known, gate on PlexiSum being openable) so the first
    // workbook open never waits on the code-split chunk.
    warmSumUniverChunk();
    setContainerLoading(appGrid, false);
    appGrid?.setAttribute('aria-busy', 'false');
    setStatus(appStatus, appsResult?.error ? 'Using local app catalog' : 'PlexiSuite apps ready');

    if (recentResult?.error) {
        state.recent = [];
        if (!state.activeAppId) {
            renderError(recentGrid, 'Recent work is unavailable right now. Your app catalog is still available.', () => {
                void loadSuiteData();
            });
        }
        setStatus(recentStatus, 'Recent work unavailable', 'status');
    } else {
        state.recent = Array.isArray(recentResult?.items) ? recentResult.items : [];
        // Keep data loading separate from route rendering. A deep-linked app
        // may already be active while these requests settle; rendering the
        // universal home here would overwrite that destination.
        if (!state.activeAppId) renderUniversalHome();
    }
    const feedResults = [
        ['pinned', pinnedResult, feedUi.pinnedGrid, feedUi.pinnedStatus, 'Pinned items are unavailable right now.'],
        ['shared', sharedResult, feedUi.sharedGrid, feedUi.sharedStatus, 'Shared items are unavailable right now.'],
        ['activity', activityResult, feedUi.activityGrid, feedUi.activityStatus, 'Activity is unavailable right now.'],
    ];
    for (const [name, result, grid, status, message] of feedResults) {
        if (result?.error) {
            state.feeds[name] = [];
            renderFeedFailure(grid, status, message, () => {
                void loadSuiteData();
            });
        } else {
            state.feeds[name] = Array.isArray(result?.items) ? result.items : [];
        }
        setContainerLoading(grid, false);
        grid?.setAttribute('aria-busy', 'false');
    }
    setContainerLoading(recentGrid, false);
    recentGrid?.setAttribute('aria-busy', 'false');
    if (!state.activeAppId) renderUniversalFeeds();
    state.initialized = true;
}

function updateHash(appId = null, objectId = null) {
    const existingRoute = parseSuiteHash();
    const context = {
        serverId: existingRoute?.serverId || currentChatContext().serverId,
        channelId: existingRoute?.channelId || currentChatContext().channelId,
        conversationId: existingRoute?.conversationId || currentChatContext().conversationId,
    };
    const hash = appId
        ? suiteHash({
            appId,
            objectId,
            context,
            returnPath: existingRoute?.returnPath,
        })
        : suiteHomeHash({
            context,
            returnPath: existingRoute?.returnPath,
        });
    window.history.pushState(
        { suiteApp: appId, suiteObject: objectId },
        '',
        `${window.location.pathname}${window.location.search}${hash}`,
    );
}

// Domain workspaces (PlexiSum / PlexiStash) fill the viewport instead of
// sitting inside the scrollable launcher page. The shell switches to a fixed
// flex column so the workspace host gets a real height (a spreadsheet canvas
// must not collapse to a 320px strip inside an auto-height page).
function setWorkspaceMode(active) {
    const shell = document.getElementById('plexisuite-shell');
    if (shell) shell.classList.toggle('plexisuite-workspace-mode', Boolean(active));
}

// The standalone suite shell (suite.html) owns the whole browser viewport and
// has no chat DOM to restore. "Closing the suite" there means navigating to
// the Plexichat app page.
function isStandaloneSuitePage() {
    return typeof document !== 'undefined'
        && document.body?.classList.contains('suite-page') === true;
}

function showSuiteShell() {
    const { shell, chat, launcherButton } = elements();
    if (!shell) return;
    shell.classList.remove('hidden');
    shell.setAttribute('aria-hidden', 'false');
    chat?.classList.add('hidden');
    chat?.setAttribute('aria-hidden', 'true');
    launcherButton?.setAttribute('aria-expanded', 'true');
}

function handleSwitcherKeydown(event) {
    const { switcher } = elements();
    if (!switcher || switcher.classList.contains('hidden')) return;
    const items = [...switcher.querySelectorAll('.plexisuite-switcher-item:not([disabled])')];
    if (event.key === 'Escape') {
        event.preventDefault();
        closeSwitcher();
        return;
    }
    if (!items.length || !['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const current = items.indexOf(document.activeElement);
    let next = current;
    if (event.key === 'ArrowDown') next = (current + 1 + items.length) % items.length;
    if (event.key === 'ArrowUp') next = (current - 1 + items.length) % items.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = items.length - 1;
    items[next]?.focus();
}

function closeSwitcher(restoreFocus = true) {
    const { switcher, switcherButton } = elements();
    const wasOpen = switcher && !switcher.classList.contains('hidden');
    switcher?.classList.add('hidden');
    switcherButton?.setAttribute('aria-expanded', 'false');
    if (restoreFocus && wasOpen && state.switcherPreviousFocus instanceof HTMLElement) {
        state.switcherPreviousFocus.focus();
    }
    state.switcherPreviousFocus = null;
}

function restoreChatContext(route) {
    if (!route) return;
    const serverId = route.serverId;
    const channelId = route.channelId || route.conversationId;

    // Start the callback in a promise microtask: Promise.resolve(fn()) still
    // evaluates fn() synchronously and would leak a throwing chat adapter.
    void Promise.resolve().then(async () => {
        // Chat-side restoration (selectServer/autoOpenLastChat) records its own
        // history entries. Those would stack on top of the suite exit entry
        // pushed by pushSuiteExitLocation(), so browser Back would reopen chat
        // home instead of the Suite app the user just left. Redirect pushes to
        // replaces for the duration of the restoration only.
        const originalPushState = window.history.pushState;
        window.history.pushState = function replaceOnlyPushState(...args) {
            return window.history.replaceState.apply(window.history, args);
        };
        try {
            if (!channelId) {
                // The Suite route carried no chat context (e.g. a cold deep link
                // into an app before any channel was selected). Restore the last
                // chat instead of dropping the user onto a blank surface.
                if (typeof window.autoOpenLastChat === 'function') {
                    await window.autoOpenLastChat();
                } else if (typeof window.selectServer === 'function') {
                    await window.selectServer('home', false);
                }
                return;
            }
            if (serverId && typeof window.selectServer === 'function') {
                await window.selectServer(serverId, false);
            } else if (typeof window.selectServer === 'function') {
                await window.selectServer('home', false);
            }
            if (typeof window.selectChannel === 'function') {
                await window.selectChannel(channelId);
            }
        } finally {
            // Only unwrap while our patch is still installed: if another
            // subsystem swapped pushState meanwhile, leave theirs in place.
            if (window.history.pushState === replaceOnlyPushState) {
                window.history.pushState = originalPushState;
            }
        }
    }).catch((error) => {
        console.warn('Could not restore chat context:', error);
    });
}

function pushSuiteExitLocation(route) {
    if (route?.returnPath) {
        window.history.pushState({}, '', route.returnPath);
    } else {
        // The explicit header action is an exit to Plexichat, not merely
        // a visual close. Do not leave a Suite hash in the address bar.
        window.history.pushState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

function closeSuiteShell(updateLocation = true) {
    // Standalone suite shell: exiting to Plexichat is a real page navigation.
    if (isStandaloneSuitePage()) {
        window.location.href = '/app';
        return;
    }
    state.routeGeneration += 1;
    const { shell, chat, launcherButton } = elements();
    const route = parseSuiteHash();
    closeSwitcher();
    shell?.classList.add('hidden');
    shell?.setAttribute('aria-hidden', 'true');
    chat?.classList.remove('hidden');
    chat?.setAttribute('aria-hidden', 'false');
    launcherButton?.setAttribute('aria-expanded', 'false');
    state.activeAppId = null;
    restoreChatContext(route);
    if (updateLocation) {
        pushSuiteExitLocation(route);
    }
}

// When the dedicated editor (opened from a Suite artifact workspace) closes
// while a Suite deep link is still in the address bar, drop the stale Suite
// route so the URL matches the UI the user is actually looking at.
function resetEmbeddedArtifactHash() {
    const route = parseSuiteHash();
    if (!route?.appId) return;
    pushSuiteExitLocation(route);
}

async function openArtifactWorkspace(app, item, routeGeneration = state.routeGeneration) {
    const artifactId = item?.id;
    const { recentGrid, recentTitle, recentStatus } = elements();
    const isCurrentRoute = () => routeGeneration === state.routeGeneration
        && state.activeAppId === app.id;
    if (!isCurrentRoute()) return;
    if (!artifactId) {
        window.showToast(`This ${app.label} item has no artifact id.`, 'error');
        return;
    }

    // Launcher projections intentionally omit payload and permission-sensitive
    // fields. Always resolve the full artifact through the authorized API
    // before rendering a workspace. Invalidate any in-flight list load so it
    // cannot overwrite the workspace with the list once it resolves.
    state.domainLoadSeq += 1;
    setContainerLoading(recentGrid, true, `Loading ${app.label}...`);
    const result = await getArtifact(artifactId);
    if (!isCurrentRoute()) return;
    if (result?.error) {
        window.showToast(`Could not open ${app.label}: ${result.error.message || 'artifact unavailable'}`, 'error');
        return;
    }

    const artifact = result?.artifact || result?.data || result;
    if (!artifact || artifact.id == null) {
        window.showToast(`Could not open ${app.label}: artifact not found.`, 'error');
        return;
    }

    setContainerLoading(recentGrid, false);
    recentGrid?.setAttribute('aria-busy', 'false');
    // Scribe/Script/Board are full-page workspaces now: give them the same
    // fixed-height, fill-the-viewport shell that PlexiSum uses, so the embedded
    // editor occupies the remaining space instead of scrolling inline.
    setWorkspaceMode(true);
    recentTitle.textContent = `${app.label} workspace`;
    setStatus(recentStatus, 'Loaded');
    await mountArtifactWorkspace(recentGrid, artifact, app.id, {
        onBack: () => void openSuiteHome(app.id),
    });
}

/**
 * Minimal "new collection" flow for PlexiStash: prompt for a name and create
 * a personal collection, then refresh the home so it appears in the sidebar.
 */
async function createStashCollectionFlow() {
    const name = (window.prompt('Name your new collection:') || '').trim();
    if (!name) return;
    try {
        const result = await createStashCollection({ name, scope: 'personal' });
        if (result?.error) {
            window.showToast(`Could not create collection: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        window.showToast('Collection created', 'success');
        void loadDomainHome('plexistash', null, state.routeGeneration, null);
    } catch (err) {
        console.error('Failed to create collection:', err);
        window.showToast('Could not create collection', 'error');
    }
}

async function createDomainItem(appId) {
    if (appId === 'plexistash') {
        await openStashCreator();
        return;
    }
    // Scribe/Script/Board each route to their own editor creation flow (the
    // same handlers their home empty-state CTAs use) — never to a Sum workbook.
    if (ARTIFACT_DOMAIN_APPS.includes(appId)) {
        const app = getSuiteAppManifest(appId);
        const creator = resolveSuiteCreator(app?.createAction);
        if (typeof creator === 'function') {
            creator();
        } else {
            window.showToast(`${app?.label || appId} editor is still loading. Please try again.`, 'warning');
        }
        return;
    }
    // PlexiSum: create a workbook through the Sum domain API.
    const result = await createSumWorkbook({ title: 'Untitled workbook', scope: 'personal' });
    if (result?.error) {
        window.showToast(`Could not create workbook: ${result.error.message || 'request failed'}`, 'error');
        return;
    }
    updateHash('plexisum', result?.id || null);
    void openSuiteHome('plexisum', result, false);
    window.showToast('Workbook created', 'success');
}

/**
 * Creator dialog for PlexiStash items — the single creation surface for the
 * app. Supports note / link / shortcut creation and file upload; entry points
 * (the action-row buttons, "+ New") open it with ``initialType`` pre-selected
 * or unfiltered, but all share this one form and submit logic.
 *
 * @param {{initialType?: 'note'|'link'|'shortcut'|'file'}} [options]
 */
async function openStashCreator({ initialType = null } = {}) {
    const overlay = document.createElement('div');
    overlay.className = 'plexisuite-dialog-overlay';
    const dialog = document.createElement('div');
    dialog.className = 'plexisuite-dialog plexistash-creator';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-label', 'Create Stash item');
    dialog.innerHTML = `
        <h3>New Stash item</h3>
        <label class="plexisuite-field">
            <span>Type</span>
            <select class="form-input" data-field="type">
                <option value="note">Note</option>
                <option value="link">Link</option>
                <option value="shortcut">Shortcut</option>
                <option value="file">File upload</option>
            </select>
        </label>
        <label class="plexisuite-field">
            <span>Title</span>
            <input type="text" class="form-input" data-field="title" maxlength="500" placeholder="Item title" />
        </label>
        <label class="plexisuite-field" data-only="link">
            <span>URL</span>
            <input type="url" class="form-input" data-field="url" placeholder="https://..." />
        </label>
        <label class="plexisuite-field" data-only="shortcut">
            <span>Target item id</span>
            <input type="text" class="form-input" data-field="target" placeholder="Stash item id" />
        </label>
        <label class="plexisuite-field">
            <span>Collection</span>
            <select class="form-input" data-field="collection">
                <option value="">— No collection —</option>
            </select>
        </label>
        <div class="plexisuite-field" data-only="file">
            <span>File</span>
            <input type="file" class="form-input" data-field="file" />
        </div>
        <p class="plexisuite-dialog-error" role="alert"></p>
        <div class="plexisuite-dialog-actions">
            <button type="button" class="btn btn-secondary" data-choice="cancel">Cancel</button>
            <button type="button" class="btn btn-primary" data-choice="create">Create</button>
        </div>
    `;
    const errorEl = dialog.querySelector('.plexisuite-dialog-error');
    const typeSel = dialog.querySelector('[data-field="type"]');
    const collectionSel = dialog.querySelector('[data-field="collection"]');

    const syncVisibility = () => {
        const type = typeSel.value;
        dialog.querySelectorAll('[data-only]').forEach((el) => {
            el.style.display = el.getAttribute('data-only') === type ? '' : 'none';
        });
    };
    typeSel.addEventListener('change', syncVisibility);
    if (initialType) {
        // Entry points pre-filter the dialog to their type (Upload → file,
        // New link → link, New note → note).
        typeSel.value = initialType;
    }
    syncVisibility();

    // Populate collections (best-effort; ignored on failure).
    try {
        const collections = await getStashCollections();
        const list = Array.isArray(collections?.items) ? collections.items : [];
        for (const collection of list) {
            const option = document.createElement('option');
            option.value = String(collection.id);
            option.textContent = collection.name;
            collectionSel.appendChild(option);
        }
    } catch {
        /* collections are optional */
    }

    const close = () => overlay.remove();
    const fail = (message) => {
        errorEl.textContent = message;
    };

    dialog.querySelector('[data-choice="cancel"]').addEventListener('click', close);
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay) close();
    });
    dialog.querySelector('[data-choice="create"]').addEventListener('click', async () => {
        errorEl.textContent = '';
        const type = typeSel.value;
        const title = dialog.querySelector('[data-field="title"]').value.trim();
        const collectionId = collectionSel.value || null;
        if (!title) {
            fail('A title is required');
            return;
        }
        try {
            if (type === 'file') {
                const fileInput = dialog.querySelector('[data-field="file"]');
                const file = fileInput.files?.[0];
                if (!file) {
                    fail('Choose a file to upload');
                    return;
                }
                const bytes = await readFileAsBytes(file);
                const result = await uploadStashFile({
                    title,
                    filename: file.name,
                    content: bytesToBase64(bytes),
                    content_type: file.type || 'application/octet-stream',
                    scope: 'personal',
                    collection_id: collectionId ? String(collectionId) : null,
                });
                if (result?.error) {
                    fail(result.error.message || 'Upload failed');
                    return;
                }
                const item = result?.item || result?.data || result;
                close();
                if (item?.id) {
                    updateHash('plexistash', item.id);
                    await openSuiteHome('plexistash', item, false);
                }
                window.showToast('Stash item uploaded', 'success');
                return;
            }
            const metadata = {};
            if (type === 'link') {
                const url = dialog.querySelector('[data-field="url"]').value.trim();
                if (!/^https?:\/\//i.test(url)) {
                    fail('A valid http(s) URL is required for links');
                    return;
                }
                metadata.url = url;
            } else if (type === 'shortcut') {
                const target = dialog.querySelector('[data-field="target"]').value.trim();
                if (!target) {
                    fail('A target item id is required for shortcuts');
                    return;
                }
                metadata.target_item_id = target;
            }
            const result = await createStashItem({
                item_type: type,
                title,
                scope: 'personal',
                collection_id: collectionId ? String(collectionId) : null,
                metadata,
            });
            if (result?.error) {
                fail(result.error.message || 'Could not create item');
                return;
            }
            const item = result?.item || result?.data || result;
            close();
            if (item?.id) {
                updateHash('plexistash', item.id);
                await openSuiteHome('plexistash', item, false);
            }
            window.showToast('Stash item created', 'success');
        } catch (error) {
            fail(error.message || 'Could not create item');
        }
    });

    overlay.appendChild(dialog);
    document.body.appendChild(overlay);
}

function bytesToBase64(bytes) {
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(binary);
}

function readFileAsBytes(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(new Uint8Array(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(file);
    });
}

/**
 * Import/open a local ``.plexisum`` file without touching the server, greeting
 * the user with the option to upload it to PlexiStash instead.
 */
async function openLocalPlexisumFile() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.plexisum,application/octet-stream';
    input.addEventListener('change', async () => {
        const file = input.files?.[0];
        if (!file) return;
        let bytes;
        let handle;
        try {
            bytes = await readFileAsBytes(file);
            const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
            handle = await openLocalWorkbook(bytes, { title: file.name.replace(/\.plexisum$/i, '') });
        } catch (error) {
            window.showToast(`Could not open .plexisum file: ${error.message || 'invalid file'}`, 'error');
            return;
        }
        const choice = await askUploadToStash(file.name);
        if (choice === 'upload') {
            await uploadLocalToStash(handle, bytes, file.name);
            handle.close();
        } else if (choice === 'open') {
            renderLocalPlexisum(handle, bytes, file.name);
        } else {
            handle.close();
        }
    });
    input.click();
}

function askUploadToStash(filename) {
    return new Promise((resolve) => {
        const overlay = document.createElement('div');
        overlay.className = 'plexisuite-dialog-overlay';
        const dialog = document.createElement('div');
        dialog.className = 'plexisuite-dialog';
        dialog.setAttribute('role', 'dialog');
        dialog.setAttribute('aria-label', 'Upload to PlexiStash?');
        dialog.innerHTML = `
            <h3>Upload to PlexiStash?</h3>
            <p>“${window.escapeHtml(filename)}” is open locally. Upload it to PlexiStash to keep it in your vault, or keep it local only.</p>
            <div class="plexisuite-dialog-actions">
                <button type="button" class="btn btn-secondary" data-choice="open">Open locally</button>
                <button type="button" class="btn btn-primary" data-choice="upload">Upload to PlexiStash</button>
            </div>
        `;
        const done = (choice) => {
            overlay.remove();
            resolve(choice);
        };
        dialog.querySelector('[data-choice="open"]').addEventListener('click', () => done('open'));
        dialog.querySelector('[data-choice="upload"]').addEventListener('click', () => done('upload'));
        overlay.addEventListener('click', (event) => {
            if (event.target === overlay) done(null);
        });
        overlay.appendChild(dialog);
        document.body.appendChild(overlay);
    });
}

async function uploadLocalToStash(handle, bytes, filename) {
    const { recentGrid } = elements();
    setContainerLoading(recentGrid, true, 'Uploading to PlexiStash...');
    try {
        const result = await uploadStashFile({
            title: handle.workbook.title || filename.replace(/\.plexisum$/i, ''),
            filename: filename || `${handle.workbook.title || 'workbook'}.plexisum`,
            content: bytesToBase64(bytes),
            content_type: 'application/x-plexisum',
            scope: 'personal',
            metadata: { kind: 'plexisum', revision: handle.workbook.current_revision },
        });
        if (result?.error) {
            window.showToast(`Could not upload to PlexiStash: ${result.error.message || 'request failed'}`, 'error');
            return;
        }
        const item = result?.item || result?.data || result;
        window.showToast('Uploaded to PlexiStash', 'success');
        if (item?.id) {
            updateHash('plexistash', item.id);
            await openSuiteHome('plexistash', item, false);
        }
    } finally {
        setContainerLoading(recentGrid, false);
    }
}

function renderLocalPlexisum(handle, bytes, filename) {
    const { recentGrid, recentTitle, recentStatus } = elements();
    if (!recentGrid) return;
    setContainerLoading(recentGrid, false);
    recentGrid.innerHTML = '';
    recentGrid.classList.add('plexisuite-workspace-grid');
    setWorkspaceMode(true);
    recentTitle.textContent = 'Local workbook';
    setStatus(recentStatus, 'Local file');
    mountLocalPlexisum(recentGrid, {
        handle,
        filename,
        onUpload: () => void uploadLocalToStash(handle, bytes, filename),
        onBack: () => void openSuiteHome('plexisum'),
        onResyncFromServer: () => resyncWorkbookFromServer(handle.workbook.id, handle.workbook.title),
    });
}

/** Replace the current local copy with the live server copy of a workbook. */
async function resyncWorkbookFromServer(workbookId, title) {
    try {
        const file = await downloadSumWorkbookFile(workbookId);
        if (file?.error || !file?.content) {
            window.showToast('Could not re-download the server copy', 'error');
            return false;
        }
        const bytes = base64ToBytes(file.content);
        const { openLocalWorkbook } = await import('./apps/plexisum/local-file.js');
        const fresh = await openLocalWorkbook(bytes, { title });
        renderLocalPlexisum(fresh, bytes, `${title || 'workbook'}.plexisum`);
        return true;
    } catch (error) {
        window.showToast(`Could not re-download the server copy: ${error.message || 'request failed'}`, 'error');
        return false;
    }
}

async function openSuiteHome(appId = null, selectedItem = null, updateLocation = true) {
    try {
        await openSuiteHomeInner(appId, selectedItem, updateLocation);
    } catch (err) {
        // Callers use `void openSuiteHome(...)` so a rejection would surface as
        // an unhandled error. Recover to the universal home instead of leaving
        // the shell stuck on a broken app destination.
        console.error('openSuiteHome failed:', err);
        state.activeAppId = null;
        const routeUi = elements();
        setContainerLoading(routeUi.recentGrid, false);
        routeUi.recentGrid?.setAttribute('aria-busy', 'false');
        if (typeof renderUniversalHome === 'function') renderUniversalHome();
        window.showToast('Could not open this app. Please try again.', 'error');
    }
}

async function openSuiteHomeInner(appId = null, selectedItem = null, updateLocation = true) {
    // Invalidate any universal search render before changing destinations.
    // Otherwise an obsolete request can leave a spinner or aria-busy state on
    // the next app home after its finally block correctly ignores stale data.
    state.searchRequestSeq += 1;
    cancelSearchDebounce();
    const routeUi = elements();
    setContainerLoading(routeUi.recentGrid, false);
    routeUi.recentGrid?.setAttribute('aria-busy', 'false');
    if (appId && !getSuiteAppManifest(appId)) {
        // Unknown app ids must never silently drop the user back into chat:
        // render the Suite home (the standalone shell keeps its chrome).
        state.activeAppId = null;
        if (!isStandaloneSuitePage()) window.closeSuiteShell(false);
        renderUniversalHome();
        window.showToast('Unknown PlexiSuite app — showing the Suite home instead.', 'warning');
        return;
    }
    const routeGeneration = ++state.routeGeneration;
    // Claim the route before any await. The data loader uses this state to
    // avoid presenting the universal home over a requested app destination.
    state.activeAppId = appId;
    showSuiteShell();
    closeSwitcher();
    // The search box is shared across apps; clear a stale query so it does
    // not silently filter the newly opened app's domain list.
    const searchInput = elements().search;
    if (searchInput && searchInput.value) {
        searchInput.value = '';
    }
    if (updateLocation) updateHash(appId, selectedItem?.id || null);

    if (!state.initialized) {
        if (!state.activeAppId) renderUniversalHome();
        if (!state.suiteDataPromise) {
            state.suiteDataPromise = loadSuiteData().finally(() => {
                state.suiteDataPromise = null;
            });
        }
        await state.suiteDataPromise;
    }
    if (routeGeneration !== state.routeGeneration) return;
    if (appId) {
        const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
        if (appId === 'plexichat') {
            window.closeSuiteShell(updateLocation);
            if (!updateLocation) {
                // Browser back/forward should land on the canonical chat URL;
                // the restored server/channel context is applied by
                // restoreChatContext(), not encoded in an unknown hash.
                window.history.replaceState(
                    {},
                    '',
                    `${window.location.pathname}${window.location.search}`,
                );
            }
            return;
        }
        if (!isAppOpenable(app)) {
            window.history.replaceState({}, '', `${window.location.pathname}${window.location.search}`);
            renderUniversalHome();
            window.showToast(`${app?.label || 'This app'} is currently unavailable.`, 'warning');
            return;
        }
        renderAppHome(appId, selectedItem, routeGeneration);
        if (routeGeneration !== state.routeGeneration) return;
    } else renderUniversalHome();
}

function openAppHome(appId, selectedItem = null) {
    const app = state.apps.find((entry) => entry.id === appId) || getSuiteAppManifest(appId);
    if (!app) return;
    if (!isAppOpenable(app)) {
        window.showToast(`${app.label} is currently unavailable.`, 'warning');
        return;
    }
    if (appId === 'plexichat') {
        // closeSuiteShell() both records the suite exit history entry and
        // restores the chat context (restoreChatContext); an explicit
        // selectServer() here would push a duplicate /app entry on top and
        // break browser Back back into the Suite app.
        window.closeSuiteShell();
        return;
    }
    void openSuiteHome(appId, selectedItem);
}

function renderSwitcher() {
    const { switcher, switcherButton } = elements();
    if (!switcher) return;
    state.switcherPreviousFocus = document.activeElement;
    switcher.innerHTML = '';
    for (const app of state.apps) {
        const item = document.createElement('button');
        item.type = 'button';
        item.className = 'plexisuite-switcher-item';
        item.setAttribute('role', 'menuitem');
        item.append(createIcon(app.icon));
        const label = document.createElement('span');
        label.textContent = app.label;
        item.appendChild(label);
        if (isAppOpenable(app)) {
            item.addEventListener('click', () => openAppHome(app.id));
        } else {
            item.disabled = true;
            item.setAttribute('aria-disabled', 'true');
        }
        switcher.appendChild(item);
    }
    switcher.classList.remove('hidden');
    switcherButton?.setAttribute('aria-expanded', 'true');
    switcher.querySelector('.plexisuite-switcher-item:not([disabled])')?.focus();
}

async function handleSearch(event) {
    const query = event.target.value.trim().toLowerCase();
    const requestSeq = ++state.searchRequestSeq;
    const { recentGrid, recentStatus, recentTitle } = elements();

    if (DOMAIN_SEARCH_APPS.includes(state.activeAppId)) {
        // This branch filters already-loaded in-memory items for instant
        // feedback. Domain apps additionally fire a debounced server-side
        // title search so results are not limited to the first loaded page.
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        const app = getSuiteAppManifest(state.activeAppId);
        if (app) recentTitle.textContent = app.label || 'Search results';
        if (state.activeAppId === 'plexisum' || state.activeAppId === 'plexistash') {
            const appId = state.activeAppId;
            renderDomainItems(appId, filterByText(state[appId === 'plexistash' ? 'stash' : 'sum'].items, query, [
                'title',
                'description',
                'item_type',
                'scope',
                'tags',
                'current_revision',
            ]), state[appId === 'plexistash' ? 'stash' : 'sum'].hasMore);
            cancelSearchDebounce();
            await searchGate.wait(250);
            if (requestSeq !== state.searchRequestSeq || state.activeAppId !== appId) return;
            await loadDomainHome(appId, null, state.routeGeneration, query);
            return;
        }
        const source = state.artifactItems[state.activeAppId] || [];
        renderArtifactDomainView(
            state.activeAppId,
            filterArtifactDomainItems(state.activeAppId, source, query),
            query,
        );
        return;
    }

    const filteredApps = state.apps.filter((app) => app.label.toLowerCase().includes(query));
    document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
        card.classList.toggle('hidden', Boolean(query) && !filteredApps.some((app) => app.id === card.dataset.appId));
    });

    if (!query) {
        cancelSearchDebounce();
        document.querySelectorAll('.plexisuite-app-card').forEach((card) => {
            card.classList.remove('hidden');
        });
        setContainerLoading(recentGrid, false);
        recentGrid?.setAttribute('aria-busy', 'false');
        renderUniversalHome();
        return;
    }

    cancelSearchDebounce();
    // Avoid consuming a request/rate-limit slot for every keystroke while
    // keeping sequence protection below for requests that are already in flight.
    await searchGate.wait(200);
    if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;

    recentTitle.textContent = 'Search results';
    setStatus(recentStatus, 'Searching PlexiSuite...');
    setContainerLoading(recentGrid, true, 'Searching PlexiSuite...');
    try {
        const result = await searchSuite(query);
        if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;
        if (result?.error) {
            renderError(recentGrid, result.error.message || 'Search is unavailable.', () => {
                void handleSearch({ target: elements().search });
            });
            setStatus(recentStatus, 'Search unavailable', 'alert');
            return;
        }
        const items = Array.isArray(result?.items) ? result.items : [];
        renderRecent(items);
        setStatus(recentStatus, `${items.length} result${items.length === 1 ? '' : 's'}`);
    } catch (error) {
        if (requestSeq !== state.searchRequestSeq || state.activeAppId !== null) return;
        renderError(recentGrid, error.message || 'Search is unavailable.', () => {
            void handleSearch({ target: elements().search });
        });
        setStatus(recentStatus, 'Search unavailable', 'alert');
    } finally {
        if (requestSeq === state.searchRequestSeq && state.activeAppId === null) {
            setContainerLoading(recentGrid, false);
            recentGrid?.setAttribute('aria-busy', 'false');
        }
    }
}

function handleHashChange() {
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    const route = parseSuiteHash();
    if (!route) {
        // The standalone suite shell has no chat to fall back to; an emptied
        // or unrecognized hash lands on the Suite home instead.
        if (isStandaloneSuitePage()) {
            void openSuiteHome();
            return;
        }
        window.closeSuiteShell(false);
        return;
    }
    void openSuiteHome(
        route.appId,
        route.objectId ? { id: route.objectId } : null,
        false,
    );
}

/**
 * Resolve a create-action string to an executable creator, using an
 * extensible registry so suite apps can wire their own create handlers
 * without editing the launcher's dispatch ladder.
 *
 * Returns a function to invoke for a known action, the string 'loading'
 * when the editor adapter hasn't finished loading yet, or null when no
 * handler is registered (caller surfaces a "not wired yet" toast).
 */
function resolveSuiteCreator(createAction) {
    if (!createAction) return null;
    const editorCreators = {
        'create-plexiscribe': window.createPlexiscribe,
        'create-plexiscript': window.createPlexiscript,
        'create-plexiboard': window.createWhiteboard,
    };
    if (createAction in editorCreators) {
        const creator = editorCreators[createAction];
        return typeof creator === 'function' ? creator : 'loading';
    }
    if (createAction === 'create-plexistash-item') return () => void createDomainItem('plexistash');
    if (createAction === 'create-plexisum-workbook') return () => void createDomainItem('plexisum');
    if (
        window.SuiteAppCreators
        && typeof window.SuiteAppCreators[createAction] === 'function'
    ) {
        return window.SuiteAppCreators[createAction];
    }
    return null;
}

function init() {
    if (state.initialized || typeof document === 'undefined') return;
    const ui = elements();
    if (!ui.shell || !ui.launcherButton) return;
    state.initialized = false;

    ui.launcherButton.addEventListener('click', () => {
        // On the chat page the mark opens the standalone suite shell. On the
        // standalone page the shell chrome owns this button as the app-picker
        // trigger; navigating home here would both fight the picker and push
        // an extra #suite=home entry onto browser history.
        if (isStandaloneSuitePage()) return;
        window.location.href = '/suite';
    });
    // Note: the duplicate "Open Plexichat" header button (#plexisuite-back-chat)
    // was removed from app.html — chat opens via its app card / rail item.
    ui.switcherButton?.addEventListener('click', () => {
        if (ui.switcher?.classList.contains('hidden')) renderSwitcher();
        else closeSwitcher();
    });
    ui.switcher?.addEventListener('keydown', handleSwitcherKeydown);
    ui.search?.addEventListener('input', handleSearch);
    ui.createButton?.addEventListener('click', () => {
        if (state.activeAppId) {
            const app = getSuiteAppManifest(state.activeAppId);
            const createAction = app?.createAction;
            const creator = resolveSuiteCreator(createAction);
            if (typeof creator === 'function') {
                creator();
            } else if (creator === 'loading') {
                window.showToast(`${app?.label || 'This app'} editor is still loading. Please try again.`, 'warning');
            } else {
                window.showToast(`${app?.label || 'This app'} creation is not wired yet.`, 'info');
            }
        } else {
            window.showToast('Choose an app to create something new.', 'info');
        }
    });
    window.addEventListener('hashchange', handleHashChange);
    window.addEventListener('popstate', handleHashChange);

    // All entry-main modules finish evaluating before DOMContentLoaded, so
    // window.ArtifactPanel is guaranteed to be available by init time.
    if (
        typeof window.ArtifactPanel !== 'undefined'
        && typeof window.ArtifactPanel.on === 'function'
    ) {
        window.ArtifactPanel.on('close', resetEmbeddedArtifactHash);
    }

    let route = parseSuiteHash();
    if (!route && !window.location.hash) {
        route = parseSuiteHash(initialSuiteHash);
    }
    window.PLEXISUITE_INITIAL_HASH_CONSUMED = true;
    window.PLEXISUITE_INITIAL_HASH = '';
    if (route) {
        void openSuiteHome(
            route.appId,
            route.objectId ? { id: route.objectId } : null,
            false,
        );
    } else if (window.location.hash) {
        window.history.replaceState(
            {},
            '',
            `${window.location.pathname}${window.location.search}`,
        );
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init, { once: true });
} else {
    init();
}

window.openSuiteHome = openSuiteHome;
window.closeSuiteShell = closeSuiteShell;
window.initSuiteLauncher = init;

export { init as initSuiteLauncher, openSuiteHome, closeSuiteShell };
